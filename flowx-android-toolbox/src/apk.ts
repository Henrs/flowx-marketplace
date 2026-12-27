import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { appendFile, chmod, copyFile, lstat, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { ToolError, installationError, launch, packageName, type Input, type Link } from './adb.ts'

const limit = 1024 ** 3
type Draft = { file: string; name: string; size: number; offset: number; expires: number; busy: boolean
  source?: string; modified?: number; digest?: string; package?: string; target: string }

export function apkInfo(output: string) {
  const line = output.split('\n').find(row => row.startsWith('package:')) ?? ''
  return { package: packageName(line.match(/name='([^']+)'/)?.[1]),
    version: line.match(/versionName='([^']*)'/)?.[1] || '—', code: line.match(/versionCode='(\d+)'/)?.[1] || '—' }
}

async function fingerprint(file: string, signal: AbortSignal) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file, { signal })) hash.update(bytes)
  return hash.digest('hex')
}

// 本机选择与浏览器拖入都生成私有快照，确认只绑定当前连接和快照，十分钟后回收。
export function installer(root: string, getAapt: () => Promise<string>) {
  const drafts = new Map<string, Draft>()
  const folder = join(root, 'staging')
  async function init() {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    for (const file of await readdir(folder)) {
      if (/^[a-f0-9-]{36}\.apk$/.test(file)) await rm(join(folder, file), { force: true })
    }
  }
  async function remove(id: string) {
    const draft = drafts.get(id)
    if (!draft) return
    drafts.delete(id)
    await rm(draft.file, { force: true })
  }
  async function prune() {
    for (const [id, draft] of drafts) if (!draft.busy && draft.expires < Date.now()) await remove(id)
  }
  function find(data: Input, target: string) {
    const id = typeof data.id === 'string' ? data.id : ''
    const draft = drafts.get(id)
    if (!draft || draft.target !== target || draft.expires < Date.now()) throw new ToolError('expired')
    if (draft.busy) throw new ToolError('busy')
    return { draft, id }
  }
  async function begin(data: Input, target: string) {
    const source = typeof data.path === 'string' ? data.path : undefined
    if (source !== undefined && (!source || source.includes('\0') || !isAbsolute(source))) throw new ToolError('apk')
    const info = source && isAbsolute(source) ? await lstat(source).catch(() => null) : null
    const name = source ? basename(source) : data.name
    const size = source ? info?.size : data.size
    if (typeof name !== 'string' || !/\.apk$/i.test(name) || typeof size !== 'number' ||
        !Number.isSafeInteger(size) || size < 1 || size > limit || (source && !info?.isFile())) throw new ToolError('apk')
    if (drafts.size >= 6) throw new ToolError('busy')
    const id = randomUUID()
    const file = join(folder, id + '.apk')
    const draft = { file, name, source, modified: info?.mtimeMs, target, size, offset: 0, busy: true, expires: Date.now() + 600000 }
    drafts.set(id, draft)
    try {
      if (source) {
        await copyFile(source, file)
        await chmod(file, 0o600)
        draft.offset = size
      } else await writeFile(file, '', { flag: 'wx', mode: 0o600 })
      return { id }
    } catch {
      await remove(id)
      throw new ToolError('apk')
    } finally { draft.busy = false }
  }
  async function prepare(action: string, data: Input, target: string, signal: AbortSignal) {
    if (action === 'begin') return begin(data, target)
    const { draft, id } = find(data, target)
    if (action === 'discard') { await remove(id); return {} }
    draft.busy = true
    try {
      if (action === 'chunk') {
        if (draft.digest || data.offset !== draft.offset || typeof data.bytes !== 'string' ||
            data.bytes.length > 4194304) throw new ToolError('upload')
        const chunk = Buffer.from(data.bytes, 'base64')
        if (!chunk.length || draft.offset + chunk.length > draft.size) throw new ToolError('upload')
        await appendFile(draft.file, chunk)
        draft.offset += chunk.length
        draft.expires = Date.now() + 600000
        return { offset: draft.offset }
      }
      if (draft.offset !== draft.size || (await lstat(draft.file)).size !== draft.size) throw new ToolError('upload')
      const aapt = await getAapt()
      if (!aapt) throw new ToolError('aapt')
      const result = await promisify(execFile)(aapt, ['dump', 'badging', draft.file], {
        signal, timeout: 30000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8'
      }).catch(error => { throw new ToolError(error.code === 'ENOENT' ? 'aapt' : 'apk') })
      const info = apkInfo(result.stdout)
      draft.digest = await fingerprint(draft.file, signal)
      draft.package = info.package
      draft.expires = Date.now() + 600000
      return { id, name: draft.name, size: draft.size, modified: draft.modified, ...info }
    } catch (error) {
      await remove(id)
      throw error
    } finally { draft.busy = false }
  }

  async function install(link: Link, data: Input, target: string, stage: (phase: string) => void) {
    const { draft, id } = find(data, target)
    if (!draft.digest || !draft.package || data.confirm !== draft.package) throw new ToolError('confirm')
    draft.busy = true
    try {
      stage('checking')
      if (await fingerprint(draft.file, link.signal) !== draft.digest) throw new ToolError('changed')
      if (draft.source) {
        const current = await lstat(draft.source).catch(() => null)
        if (!current?.isFile() || current.size !== draft.size || current.mtimeMs !== draft.modified ||
            await fingerprint(draft.source, link.signal) !== draft.digest) throw new ToolError('changed')
      }
      stage('installing')
      const output = (await link.run(['install', '-r', draft.file], 180000)).toString()
      if (!/^Success\s*$/m.test(output)) throw new ToolError(installationError(output))
      if (data.launch === true) {
        stage('launching')
        await launch(link, draft.package).catch(() => { throw new ToolError('installedOnly') })
      }
    } finally { await remove(id) }
  }
  return { init, prune, prepare, install }
}
