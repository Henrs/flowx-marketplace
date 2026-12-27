import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, constants, copyFile, lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { tools, ToolError, type Input } from './adb.ts'

const execute = promisify(execFile)
export const serverVersion = '5.0.1'
// 固定官方发布物及其发布摘要。SDK 使用 Google 仓库清单，投屏组件使用上游 Release。
const catalog = [
  { id: 'adb', file: 'platform-tools_r37.0.3-darwin.zip', binary: 'adb', digest: 'd48920e2650321710b4d15d3acd9e277d59cd55b' },
  { id: 'aapt', file: 'build-tools_r36_macosx.zip', binary: 'aapt', digest: '199ae0047ee61e842f8ee0c6d3918e44fb9a1f83' },
  { id: 'mirror', file: 'scrcpy-server-v' + serverVersion, binary: 'scrcpy-server',
    digest: '764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536' }
]
async function matches(path: string, digest: string) {
  const hash = createHash(digest.length === 64 ? 'sha256' : 'sha1')
  for await (const data of createReadStream(path)) hash.update(data)
  return hash.digest('hex') === digest
}
async function locate(paths: string[], flag = constants.X_OK) {
  for (const path of paths) {
    if (isAbsolute(path) && await access(path, flag).then(() => true, () => false)) return path
  }
  return ''
}

// 复用主机 SDK，只有缺失时才使用私有目录。协议和服务端严格配套。
export async function discover(root: string, config: Input) {
  const sdk = await tools(config)
  const dirs = ['/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH ?? '').split(delimiter)]
  const find = (file: string) => dirs.map(dir => join(dir, file))
  const adb = await locate([sdk.adb, ...find('adb'), join(root, 'adb', 'adb')])
  const aapt = await locate([sdk.aapt, ...find('aapt'), join(root, 'aapt', 'aapt')])
  const native = await locate(find('scrcpy'))
  let mirror = ''
  for (const path of [join(root, 'mirror', 'scrcpy-server'), ...find('../share/scrcpy/scrcpy-server'), '/usr/share/scrcpy/scrcpy-server']) {
    if (isAbsolute(path) && await matches(path, catalog[2].digest).catch(() => false)) { mirror = path; break }
  }
  return { adb, aapt, mirror, native, mac: process.platform === 'darwin', serverVersion,
    components: catalog.map(({ id, file }) => ({ id, file })) }
}

// 不接受页面提供的下载地址或程序。离线导入与下载走相同的验证及独立目录发布流程。
export async function prepareTool(root: string, data: Input, signal: AbortSignal) {
  const entry = catalog.find(item => item.id === data.component)
  if (!entry || data.accept !== true || (process.platform !== 'darwin' && entry.id !== 'mirror')) throw new ToolError('invalid')
  await mkdir(root, { recursive: true, mode: 0o700 })
  const temp = await mkdtemp(join(root, '.setup-'))
  try {
    const archive = join(temp, entry.file)
    const url = entry.id === 'mirror' ? 'https://github.com/Genymobile/scrcpy/releases/download/v' + serverVersion + '/' + entry.file :
      'https://dl.google.com/android/repository/' + entry.file
    if (data.path) {
      if (typeof data.path !== 'string' || !isAbsolute(data.path) || !(await lstat(data.path)).isFile()) throw new ToolError('invalid')
      await copyFile(data.path, archive)
    } else {
      await execute('/usr/bin/curl', ['-q', '--proto', '=https', '--proto-redir', '=https', '-fsSL',
        '--max-filesize', '268435456', '--max-time', '180', '-o', archive, url], { signal })
    }
    if (!await matches(archive, entry.digest)) throw new ToolError('checksum')
    let source = join(temp, 'release')
    await mkdir(source)
    if (entry.id === 'mirror') await rename(archive, join(source, entry.binary))
    else {
      await execute('/usr/bin/unzip', ['-q', archive, '-d', source], { signal })
      const folder = (await readdir(source, { withFileTypes: true })).find(item => item.isDirectory())
      if (!folder) throw new ToolError('setup')
      source = join(source, folder.name)
      await execute(join(source, entry.binary), ['version'], { signal, timeout: 10000 })
    }
    signal.throwIfAborted()
    await rename(source, join(root, entry.id))
  } catch (error) {
    throw error instanceof ToolError ? error : new ToolError('setup')
  } finally { await rm(temp, { recursive: true, force: true }) }
}

export function endpoint(value: unknown) {
  const [host, port, extra] = typeof value === 'string' ? value.trim().split(':') : []
  if (extra !== undefined || !isIPv4(host) || !/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw new ToolError('address')
  return host + ':' + port
}

// 配对码只经标准输入传递，既不进入进程参数也不进入日志或持久存储。
export async function wireless(adb: string, data: Input, signal: AbortSignal) {
  const address = endpoint(data.address)
  const op = data.operation
  if (op !== 'pair' && op !== 'connect' && op !== 'disconnect') throw new ToolError('invalid')
  if (op === 'pair' && (typeof data.code !== 'string' || !/^\d{6}$/.test(data.code))) throw new ToolError('pair')
  const code = typeof data.code === 'string' ? data.code : ''
  await new Promise<void>((resolve, reject) => {
    const child = spawn(adb, [op, address], { signal, timeout: 25000 })
    let output = ''
    child.stdout.on('data', bytes => { if (output.length < 4096) output += bytes })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.stdin.end(op === 'pair' ? code + '\n' : '')
    child.once('error', reject)
    child.once('close', status => {
      const ok = op === 'pair' ? /successfully paired/i : op === 'connect' ? /(?:^|\n)(?:already )?connected to/i : /disconnected/i
      if (status === 0 && ok.test(output)) resolve()
      else reject(new ToolError('wireless'))
    })
  })
}
