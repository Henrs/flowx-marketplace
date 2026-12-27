import { execFile, spawn } from 'node:child_process'
import { access, constants, readdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import type { ServerResponse } from 'node:http'

const execute = promisify(execFile)
export class ToolError extends Error {}
export type Input = Record<string, unknown>
export function isInput(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
export function problem(error: unknown) {
  if (error instanceof ToolError) return error.message
  if (error instanceof Error && 'code' in error) {
    if (error.code === 'ENOENT') return 'missing'
    if (error.code === 'ENOSPC') return 'disk'
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'limit'
  }
  if (error instanceof Error && 'killed' in error && error.killed) return 'timeout'
  return 'failed'
}

// 可执行文件路径仅从可信主机配置读取，页面无法指定任意程序。
export async function tools(config: Input) {
  const roots = [config.sdkRoot, process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    join(homedir(), 'Library/Android/sdk'), join(homedir(), 'Android/Sdk')]
  const suffix = process.platform === 'win32' ? '.exe' : ''
  let adb = typeof config.adbPath === 'string' && isAbsolute(config.adbPath) ? config.adbPath : ''
  let aapt = ''
  for (const root of roots) {
    if (typeof root !== 'string' || !isAbsolute(root)) continue
    const candidate = join(root, 'platform-tools', 'adb' + suffix)
    if (!adb && await access(candidate, constants.X_OK).then(() => true, () => false)) adb = candidate
    const dir = join(root, 'build-tools')
    const versions = (await readdir(dir).catch(() => [])).filter(v => /^\d+\.\d+\.\d+$/.test(v))
    for (const version of versions.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))) {
      const file = join(dir, version, 'aapt' + suffix)
      if (await access(file, constants.X_OK).then(() => true, () => false)) {
        aapt = file
        break
      }
    }
    if (adb && aapt) break
  }
  return { adb: adb || 'adb', aapt: aapt || 'aapt' }
}

// ADB Enhanced 设备枚举移植。保留离线及未授权设备，避免混用重连前后的连接。
export function parseDevices(output: string) {
  const lines = output.split(/\r?\n/)
  const header = lines.findIndex(line => line.startsWith('List of devices attached'))
  if (header < 0) throw new ToolError('devices')
  return lines.slice(header + 1).flatMap(line => {
    const [serial, state, ...fields] = line.trim().split(/\s+/)
    if (!serial || !state || serial === '*') return []
    const model = fields.find(field => field.startsWith('model:'))?.slice(6).replaceAll('_', ' ')
    const transport = fields.find(field => /^transport_id:\d+$/.test(field))?.slice(13)
    return [{ serial, state, model: model || serial, transport: transport ?? '' }]
  })
}
export type Device = ReturnType<typeof parseDevices>[number]
export function targetArgs(devices: Device[], serial: unknown, transport: unknown) {
  const matches = devices.filter(item => item.serial === serial && item.transport === transport)
  const device = matches[0]
  if (matches.length !== 1 || device?.state !== 'device') return null
  if (device.transport) return ['-t', device.transport]
  return devices.filter(item => item.serial === serial).length === 1 ? ['-s', device.serial] : null
}

const installErrors = ['VERSION_DOWNGRADE', 'UPDATE_INCOMPATIBLE', 'INSUFFICIENT_STORAGE',
  'USER_RESTRICTED', 'NO_MATCHING_ABIS', 'OLDER_SDK', 'INVALID_APK', 'TEST_ONLY', 'MISSING_SPLIT']
export function installationError(message: string) {
  return installErrors.find(code => message.includes('INSTALL_FAILED_' + code)) ?? 'install'
}

export function connection(adb: string, target: string[], signal: AbortSignal) {
  async function run(args: string[], timeout = 12000, limit = 4, cleanup = false) {
    try {
      const result = await execute(adb, [...target, ...args], { encoding: 'buffer', timeout,
        maxBuffer: limit * 1024 * 1024, signal: cleanup ? undefined : signal, windowsHide: true })
      return result.stdout
    } catch (error) {
      if (args[0] === 'install' && error instanceof Error) {
        const text = error.message + ('stdout' in error ? String(error.stdout) : '')
        throw new ToolError(installationError(text))
      }
      throw error
    }
  }
  async function shell(...args: string[]) {
    return (await run(['shell', ...args])).toString().trim()
  }
  return { adb, target, run, shell, signal }
}
export type Link = ReturnType<typeof connection>

export function packageName(value: unknown) {
  if (typeof value !== 'string' || !/^[a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)*$/.test(value) || value.length > 255)
    throw new ToolError('package')
  return value
}

export function parsePackages(text: string) {
  return text.split(/\r?\n/).flatMap(line => {
    const name = /^package:([\w.]+)$/.exec(line)?.[1]
    return name ? [name] : []
  }).sort()
}

// 部分厂商裁剪了 dumpsys 的字段，单项缺失不能导致整个详情失效。
export async function details(link: Link) {
  const read = (...args: string[]) => link.shell(...args).catch(() => '')
  const [props, size, density, power, mem, focus, processes] = await Promise.all([
    read('getprop'), read('wm', 'size'), read('wm', 'density'), read('dumpsys', 'battery'),
    read('cat', '/proc/meminfo'), read('dumpsys', 'window', 'windows'), read('ps', '-A', '-o', 'PID,NAME')
  ])
  if (!props && !focus) throw new ToolError('disconnected')
  const properties = new Map(props.split('\n').map(line => line.split(']: [')).map(([k, v]) => [k.slice(1), v?.split(']')[0]]))
  const component = focus.match(/mCurrentFocus=.*?\s([\w.]+)\/([\w.$]+)/) ??
    focus.match(/mFocusedApp=.*?\s([\w.]+)\/([\w.$]+)/) ??
    (await read('dumpsys', 'activity', 'activities')).match(/(?:topResumedActivity|mResumedActivity)=.*?\s([\w.]+)\/([\w.$]+)/)
  const pid = component && processes.split('\n').map(line => line.trim().split(/\s+/)).find(row => row[1] === component[1])?.[0]
  return { android: properties.get('ro.build.version.release'), api: properties.get('ro.build.version.sdk'),
    cpu: properties.get('ro.product.cpu.abi'), brand: properties.get('ro.product.manufacturer'),
    size: size.split('\n').at(-1)?.split(': ').at(-1), density: density.split('\n').at(-1)?.split(': ').at(-1),
    battery: power.match(/level:\s*(\d+)/)?.[1], memory: mem.match(/MemTotal:\s*(\d+)/)?.[1],
    foreground: component?.[1], activity: component?.[2], pid }
}

export async function launch(link: Link, name: string) {
  const pkg = packageName(name)
  const component = (await link.shell('cmd', 'package', 'resolve-activity', '--brief',
    '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', pkg)).split('\n').at(-1)
  if (!component?.startsWith(pkg + '/') || !/^[\w.]+\/[\w.$]+$/.test(component)) throw new ToolError('launch')
  const output = await link.shell('am', 'start', '-n', "'" + component + "'")
  if (/Error|Exception/.test(output)) throw new ToolError('launch')
}

// 限制到第三方应用。破坏性操作必须再次匹配目标包名，避免选中项变化时误操作。
export async function manage(link: Link, data: Input) {
  const pkg = packageName(data.package)
  const list = parsePackages(await link.shell('pm', 'list', 'packages', '-3'))
  if (!list.includes(pkg)) throw new ToolError('package')
  if (data.operation === 'clear' || data.operation === 'uninstall') {
    if (data.confirm !== pkg) throw new ToolError('confirm')
    const result = data.operation === 'clear' ? await link.shell('pm', 'clear', pkg)
      : (await link.run(['uninstall', pkg], 60000)).toString().trim()
    if (!/^Success$/m.test(result)) throw new ToolError('failed')
    return
  }
  if (data.operation === 'stop' || data.operation === 'restart') await link.shell('am', 'force-stop', pkg)
  if (data.operation === 'start' || data.operation === 'restart') await launch(link, pkg)
  else if (data.operation !== 'stop') throw new ToolError('invalid')
}

// 实时流与快照选择相同缓冲区。只从白名单生成参数，ANR 取系统事件记录。
export function logArgs(mode: unknown, live: boolean) {
  const args = ['logcat', '-v', 'threadtime', ...(live ? ['-T'] : ['-d', '-t']), '500']
  if (mode === 'crash') args.push('-b', 'crash')
  if (mode === 'anr') args.push('-b', 'events', 'am_anr:I', '*:S')
  return args
}

// 通过同源 POST 的响应流传递日志。背压直接暂停子进程输出，退出页面时结束本次订阅。
export async function liveLogs(link: Link, response: ServerResponse, mode: unknown) {
  const args = [...link.target, ...logArgs(mode, true)]
  const child = spawn(link.adb, args, { signal: link.signal, stdio: ['ignore', 'pipe', 'ignore'] })
  await new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('spawn', () => {
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Accel-Buffering': 'no' })
      response.flushHeaders()
      child.stdout.pipe(response, { end: false })
    })
    child.once('close', () => {
      if (!response.destroyed) response.end()
      resolve()
    })
  })
}
