import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { chmod, mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { ServerResponse } from 'node:http'
import type { PluginStorage } from '@flowx/kernel'
import { ToolError, isInput, type Link } from './adb.ts'

export type Recording = {
  stop?: () => Promise<void>
  cancel?: boolean
  warning?: string
  phase: string
  started: number
}

type Capture = { id: string; serial: string; time: number; size: number; ext: 'png' | 'mp4' }
function valid(item: unknown): item is Capture {
  return isInput(item) && typeof item.id === 'string' && /^[a-f0-9-]{36}$/.test(item.id) &&
    typeof item.serial === 'string' && typeof item.time === 'number' && typeof item.size === 'number' &&
    (item.ext === 'png' || item.ext === 'mp4')
}

const name = (item: Capture) => item.id + '.' + item.ext
const keep = 100
const age = 7 * 86400000

// 二进制位于运行时分配的目录，索引通过插件存储提交。仅清理本插件生成的文件。
export function library(storage: PluginStorage, root: string) {
  const folder = join(root, 'captures')
  function list() {
    const items = storage.get('captures')
    return Array.isArray(items) ? items.filter(valid) : []
  }
  async function replace(items: Capture[]) {
    const before = list()
    const next = items.filter(item => Date.now() - item.time < age).slice(0, keep)
    if (before.length === next.length && before.every((item, index) => item.id === next[index].id)) return
    storage.set('captures', next)
    const removed = before.filter(item => !next.some(current => current.id === item.id))
    await Promise.all(removed.map(item => rm(join(folder, name(item)), { force: true })))
  }
  async function init() {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const files = await readdir(folder)
    await replace(list().filter(item => files.includes(name(item))))
    const known = new Set(list().map(name))
    for (const file of files) {
      if (!known.has(file) && /^[a-f0-9-]{36}\.(png|mp4|zip)$/.test(file))
        await rm(join(folder, file), { force: true })
    }
  }
  async function save(serial: string, ext: Capture['ext'], produce: (file: string) => Promise<void>) {
    const item = { id: randomUUID(), serial, time: Date.now(), size: 0, ext }
    const file = join(folder, name(item))
    try {
      await produce(file)
      await chmod(file, 0o600)
      item.size = (await stat(file)).size
      await validateMedia(file, ext, item.size)
    } catch (error) {
      await rm(file, { force: true })
      throw error
    }
    await replace([item, ...list()])
    return item
  }
  function selection(ids: unknown) {
    if (!Array.isArray(ids) || !ids.length || ids.length > keep) throw new ToolError('invalid')
    const selected = list().filter(item => ids.includes(item.id))
    if (selected.length !== ids.length) throw new ToolError('expired')
    return selected
  }
  async function send(ids: unknown, res: ServerResponse, signal: AbortSignal) {
    const items = selection(ids)
    const batch = items.length > 1
    const file = join(folder, batch ? randomUUID() + '.zip' : name(items[0]))
    try {
      if (batch && items.reduce((sum, item) => sum + item.size, 0) > 512 * 1024 * 1024) throw new ToolError('batch')
      if (batch) await promisify(execFile)('zip', ['-0', '-q', file, ...items.map(name)],
        { cwd: folder, signal, timeout: 120000 }).catch(() => { throw new ToolError('archive') })
      const size = (await stat(file)).size
      res.writeHead(200, { 'Content-Type': batch ? 'application/zip' : items[0].ext === 'png' ? 'image/png' : 'video/mp4',
        'Content-Length': size })
      await pipeline(createReadStream(file), res, { signal })
    } finally {
      if (batch) await rm(file, { force: true })
    }
  }
  return { init, list, send, save, prune: () => replace(list()), remove(ids: unknown) {
    const selected = new Set(selection(ids).map(item => item.id))
    return replace(list().filter(item => !selected.has(item.id)))
  } }
}

// 检查 PNG 尾块和 MP4 顶层盒边界，避免把传输截断的文件作为成功结果。
export async function validateMedia(file: string, ext: 'png' | 'mp4', size: number) {
  if (size < 32) throw new ToolError('capture')
  const handle = await open(file, 'r')
  try {
    const read = async (offset: number) => {
      const data = Buffer.alloc(16)
      const result = await handle.read(data, 0, 16, offset)
      if (result.bytesRead < 8) throw new ToolError('capture')
      return data
    }
    if (ext === 'png') {
      if ((await read(0)).subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
          (await read(size - 12)).toString('ascii', 4, 8) !== 'IEND') throw new ToolError('capture')
      return
    }
    const types = new Set<string>()
    let pos = 0
    for (let count = 0; pos < size && count < 4096; count++) {
      const box = await read(pos)
      const length = box.readUInt32BE(0)
      const bytes = length === 1 ? Number(box.readBigUInt64BE(8)) : length || size - pos
      if (bytes < (length === 1 ? 16 : 8)) throw new ToolError('capture')
      types.add(box.toString('ascii', 4, 8))
      pos += bytes
    }
    if (pos !== size || !['ftyp', 'mdat', 'moov'].every(type => types.has(type))) throw new ToolError('capture')
  } finally { await handle.close() }
}

export async function screenshot(link: Link, file: string) {
  const bytes = await link.run(['exec-out', 'screencap', '-p'], 20000, 24)
  await writeFile(file, bytes, { mode: 0o600, flag: 'wx' })
}

// 通过 exec 保持远端 PID 不变。只给命令行仍包含本次随机文件名的进程发送 SIGINT，
// 等待编码器写完 moov 再拉取。取消也走正常收尾，但不保留文件。
export async function recordScreen(link: Link, seconds: number, task: Recording, file: string) {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > 180) throw new ToolError('duration')
  const path = '/data/local/tmp/flowx-' + randomUUID() + '.mp4'
  const command = 'echo $$; exec screenrecord --bit-rate 4000000 --time-limit ' + seconds + ' ' + path
  try {
    const child = spawn(link.adb, [...link.target, 'shell', command], {
      signal: link.signal, timeout: (seconds + 15) * 1000, stdio: ['ignore', 'pipe', 'ignore']
    })
    await new Promise<void>((resolve, reject) => {
      let line = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', chunk => {
        if (line.includes('\n')) return
        line += chunk
        if (!line.includes('\n')) return
        const pid = line.split('\n')[0].trim()
        if (!/^[1-9]\d*$/.test(pid)) return
        task.phase = 'recording'
        task.started = Date.now()
        task.stop = async () => {
          await link.shell('grep -Fq ' + path + ' /proc/' + pid + '/cmdline && kill -2 ' + pid)
        }
      })
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve() : reject(new ToolError('capture')))
    })
    if (task.cancel) throw new ToolError('cancelled')
    task.phase = 'transfer'
    await link.run(['pull', path, file], 120000)
  } finally {
    delete task.stop
    await link.run(['shell', 'rm', '-f', path], 5000, 1, true).catch(() => { task.warning = 'cleanup' })
  }
}
