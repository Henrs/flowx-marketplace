// ADB Enhanced 移植及 Flowx 任务管理。来源与改动见插件目录 NOTICE。
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { Context } from '@flowx/kernel'
import { connection, details, isInput, liveLogs, logArgs, manage, parseDevices, parsePackages,
  problem, targetArgs, ToolError, type Input } from './adb.ts'
import { installer } from './apk.ts'
import { library, recordScreen, screenshot, type Recording } from './media.ts'

import { discover, prepareTool, wireless } from './environment.ts'
import { mirrors, nativeWindow } from './mirror.ts'

export const inject = ['server', 'apps']

type Task = Recording & {
  id: string; serial: string; transport: string; action: string; seconds: number
  done?: number; error?: string; capture?: string
}

// 任务按设备和连接绑定，采集与安装由主机持有。页面退出只终止查询及日志流。
function controller(ctx: Context, config: Input, root: string) {
  const lifetime = new AbortController()
  const tasks = new Map<string, Task>()
  const history = library(ctx.storage, root)
  const toolRoot = join(root, 'tools')
  const display = mirrors()
  let binaries = discover(toolRoot, config)
  let preparing = false
  const staging = installer(root, async () => (await binaries).aapt)
  let ready: Promise<void> | undefined
  function initialize() {
    if (!ready) ready = Promise.all([history.init(), staging.init()])
      .then(() => undefined).catch(() => { ready = undefined; throw new ToolError('disk') })
    return ready
  }
  async function prune() {
    await initialize()
    await staging.prune()
    await history.prune()
    for (const [id, task] of tasks) if (task.done && Date.now() - task.done > 600000) tasks.delete(id)
  }
  ctx.on('flowx/host-ready', () => { void prune().catch(() => undefined) })
  ctx.effect(() => {
    const timer = setInterval(() => { void prune().catch(() => undefined) }, 60000).unref()
    return () => { clearInterval(timer); lifetime.abort() }
  })

  function state() {
    return { history: history.list(), tasks: [...tasks.values()].map(task => ({
      id: task.id, serial: task.serial, transport: task.transport, action: task.action, started: task.started,
      phase: task.phase, seconds: task.seconds, done: task.done, error: task.error, warning: task.warning,
      capture: task.capture, canStop: Boolean(task.stop && task.phase === 'recording' && !task.done)
    })).sort((a, b) => (b.done ?? b.started) - (a.done ?? a.started)) }
  }
  async function stop(data: Input) {
    const task = typeof data.id === 'string' ? tasks.get(data.id) : undefined
    if (!task?.stop || task.done || task.phase !== 'recording' || task.serial !== data.serial ||
        task.transport !== data.transport) throw new ToolError('expired')
    task.phase = 'stopping'
    task.cancel = data.cancel === true
    try { await task.stop() }
    catch {
      if (!task.done && task.phase === 'stopping') {
        task.cancel = false
        task.phase = 'recording'
        throw new ToolError('stop')
      }
    }
  }
  function start(action: string, serial: string, transport: string, seconds: number, execute: (task: Task) => Promise<void>) {
    for (const job of tasks.values()) {
      if (job.done || job.serial !== serial) continue
      if (action === 'screenshot' && job.action === 'record' || action === 'record' && job.action === 'screenshot') continue
      throw new ToolError('busy')
    }
    const task: Task = { id: randomUUID(), serial, transport, action, seconds, started: Date.now(), phase: 'starting' }
    tasks.set(task.id, task)
    void execute(task).catch(error => { task.error = problem(error) }).finally(() => {
      task.done = Date.now()
      task.phase = 'done'
      delete task.stop
    })
    return { id: task.id }
  }

  ctx.server.route('POST', '/api/android-toolbox/:action', async req => {
    const { response, body, params: { action } } = req
    response.setHeader('Cache-Control', 'no-store')
    const peer = response.socket?.remoteAddress
    // 框架会重新包裹普通对象并写入 200。直接结束错误响应，保留正确状态与稳定错误码。
    function fail(status: number, code: string) {
      if (!response.headersSent && !response.destroyed)
        response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ problem: code }))
      else if (!response.destroyed && !response.writableEnded) response.end()
    }
    if (!peer || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer) ||
        req.headers['x-flowx-android'] !== '1') return fail(403, 'invalid')
    if (!isInput(body)) return fail(400, 'invalid')
    const signal = AbortSignal.any([lifetime.signal, req.signal])
    try {
      await initialize()
      if (action === 'state') return state()
      if (action === 'media') return await history.send(body.ids, response, signal)
      if (action === 'delete') {
        if (body.confirmed !== true) throw new ToolError('confirm')
        await history.remove(body.ids)
        return {}
      }
      if (action === 'environment') return await binaries
      if (action === 'setup') {
        if (preparing) throw new ToolError('busy')
        preparing = true
        try {
          const current = await binaries
          if (body.component === 'scan') {
            binaries = discover(toolRoot, config)
            return await binaries
          }
          if (typeof body.component !== 'string' || !['adb', 'aapt', 'mirror'].includes(body.component) ||
              (body.component === 'adb' && current.adb) || (body.component === 'aapt' && current.aapt) ||
              (body.component === 'mirror' && current.mirror)) throw new ToolError('invalid')
          await prepareTool(toolRoot, body, signal)
          binaries = discover(toolRoot, config)
          return await binaries
        } finally { preparing = false }
      }
      const { adb, aapt, mirror, native } = await binaries
      if (!adb) throw new ToolError('missing')
      const { serial, transport } = body
      const key = JSON.stringify([serial, transport])
      if (['begin', 'chunk', 'inspect', 'discard'].includes(action)) {
        if (typeof serial !== 'string' || !serial || typeof transport !== 'string') throw new ToolError('invalid')
        return await staging.prepare(action, body, key, signal)
      }
      if (action === 'wireless') {
        await wireless(adb, body, signal)
        return {}
      }
      // 控制只通过已经绑定该传输编号的套接字，不为每次移动重新枚举或选择设备。
      if (action === 'input') { display.send(key, body); return {} }
      const host = connection(adb, [], signal)
      if (action === 'version') return { adb, aapt, version: (await host.run(['version'])).toString().split('\n')[0] }
      const devices = parseDevices((await host.run(['devices', '-l'])).toString())
      if (action === 'devices') return { devices }
      const target = targetArgs(devices, serial, transport)
      if (!target || typeof serial !== 'string' || typeof transport !== 'string') throw new ToolError('disconnected')
      const link = connection(adb, target, signal)
      if (action === 'mirror') return await display.stream(link, key, mirror, body, response)
      if (action === 'window') {
        if (devices.filter(item => item.serial === serial).length !== 1) throw new ToolError('disconnected')
        await nativeWindow(native, serial, adb, lifetime.signal)
        return {}
      }
      if (action === 'preview') {
        const image = await link.run(['exec-out', 'screencap', '-p'], 15000, 24)
        if (image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new ToolError('capture')
        response.writeHead(200, { 'Content-Type': 'image/png' }).end(image)
        return
      }
      if (action === 'stop') { await stop(body); return {} }
      if (action === 'details') return await details(link)
      if (action === 'packages') return { packages: parsePackages(await link.shell('pm', 'list', 'packages', '-3')) }
      if (action === 'processes') return { processes: await link.shell('ps', '-A', '-o', 'PID,NAME') }
      if (action === 'logs') return await liveLogs(link, response, body.mode)
      if (action === 'snapshot') {
        return { logs: (await link.run(logArgs(body.mode, false))).toString() }
      }
      if (!['install', 'manage', 'screenshot', 'record'].includes(action)) throw new ToolError('invalid')
      const seconds = typeof body.seconds === 'number' ? body.seconds : 180
      if (action === 'record' && (!Number.isInteger(seconds) || seconds < 1 || seconds > 180)) throw new ToolError('duration')
      const worker = connection(adb, target, lifetime.signal)
      return start(action, serial, transport, seconds, async task => {
        if (action === 'manage') return manage(worker, body)
        if (action === 'install') return staging.install(worker, body, key, phase => { task.phase = phase })
        const item = action === 'record'
          ? await history.save(serial, 'mp4', file => recordScreen(worker, seconds, task, file))
          : await history.save(serial, 'png', file => screenshot(worker, file))
        task.capture = item.id
      })
    } catch (error) {
      const code = problem(error)
      return fail(code === 'busy' || code === 'disconnected' ? 409 : error instanceof ToolError ? 400 : 500, code)
    }
  })
}

export function apply(ctx: Context, config: unknown, icon?: URL) {
  // 允许在还没有 SDK 的机器上先打开连接引导。用户主动断开后不自动重连。
  const connector = { id: 'android-toolbox', name: 'Android 工具箱', view: 'android-toolbox',
    category: '开发工具', description: '投屏并控制 Android 设备，查看日志、采集画面和管理应用。', icon,
    async local() { /* 本机工具无需账户。 */ } }
  ctx.apps.register(connector)
  ctx.on('flowx/host-ready', () => {
    if (ctx.apps.hasBinding?.(connector.id))
      void ctx.apps.checkLocal(connector, connector.local).catch(() => undefined)
  })
  if (!isInput(config) || typeof config.dataDir !== 'string') throw new ToolError('disk')
  controller(ctx, config, join(config.dataDir, 'android-toolbox'))
}
