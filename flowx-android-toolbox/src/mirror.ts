import { spawn } from 'node:child_process'
import { randomInt, randomUUID } from 'node:crypto'
import { createConnection, type Socket } from 'node:net'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import type { ServerResponse } from 'node:http'
import { isInput, ToolError, type Input, type Link } from './adb.ts'
import { serverVersion } from './environment.ts'

const keys = new Set([3, 4, 19, 20, 21, 22, 24, 25, 26, 61, 62, 66, 67, 111, 112, 122, 123, 187])
function integer(value: unknown, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new ToolError('invalid')
  return value
}

// 仅编码白名单事件。坐标基于当前编码画面的实际像素，不能使用 CSS 容器尺寸。
export function controlPacket(event: unknown): Buffer {
  if (!isInput(event)) throw new ToolError('invalid')
  if (event.kind === 'rotate') return Buffer.from([11])
  if (event.kind === 'key' && typeof event.code === 'number' && keys.has(event.code)) {
    const packet = Buffer.alloc(28)
    packet.writeUInt32BE(event.code, 2)
    packet[15] = 1
    packet.writeUInt32BE(event.code, 16)
    return packet
  }
  if (event.kind === 'paste' && typeof event.text === 'string' && event.text && Buffer.byteLength(event.text) <= 8192) {
    const bytes = Buffer.from(event.text)
    const packet = Buffer.alloc(14)
    packet[0] = 9
    packet[9] = 1
    packet.writeUInt32BE(bytes.length, 10)
    return Buffer.concat([packet, bytes])
  }
  const width = integer(event.width, 8192)
  const height = integer(event.height, 8192)
  const pos = Buffer.alloc(12)
  pos.writeUInt32BE(integer(event.x, width - 1))
  pos.writeUInt32BE(integer(event.y, height - 1), 4)
  pos.writeUInt16BE(width, 8)
  pos.writeUInt16BE(height, 10)
  if (event.kind === 'scroll') {
    const packet = Buffer.alloc(21)
    packet[0] = 3
    pos.copy(packet, 1)
    packet.writeInt16BE(event.up === true ? 3072 : -3072, 15)
    return packet
  }
  if (event.kind !== 'touch') throw new ToolError('invalid')
  const packet = Buffer.alloc(32)
  packet[0] = 2
  packet[1] = integer(event.action, 2)
  packet.writeBigUInt64BE(BigInt(integer(event.pointer, 9)), 2)
  pos.copy(packet, 10)
  packet.writeUInt16BE(packet[1] === 1 ? 0 : 65535, 22)
  return packet
}

// ADB 转发端口可能已经监听而设备服务尚未启动，以服务端的首字节为准。
function channel(port: number, signal: AbortSignal, video: boolean): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port, signal })
    const fail = () => { socket.destroy(); reject(new ToolError('mirror')) }
    socket.once('error', fail)
    socket.once('close', fail)
    socket.setTimeout(1800, fail)
    function ready() {
      socket.setTimeout(0)
      socket.off('timeout', fail)
      socket.off('close', fail)
      socket.off('error', fail)
      socket.on('error', () => socket.destroy())
      socket.setNoDelay()
      resolve(socket)
    }
    if (video) socket.once('readable', () => {
      if (socket.read(1)?.[0] === 0) ready()
      else fail()
    })
    else socket.once('connect', ready)
  })
}

export function mirrors() {
  const sessions = new Map<string, { key: string; socket: Socket; writable: boolean }>()
  const active = new Set<string>()
  function send(key: string, data: Input) {
    const session = typeof data.id === 'string' ? sessions.get(data.id) : undefined
    if (!session || session.key !== key || !session.writable || session.socket.destroyed) throw new ToolError('expired')
    if (!Array.isArray(data.events) || !data.events.length || data.events.length > 64) throw new ToolError('invalid')
    if (session.socket.writableLength > 65536) throw new ToolError('busy')
    session.socket.write(Buffer.concat(data.events.map(controlPacket)))
  }

  // 每个流独立分配套接字和设备文件。关闭响应、设备掉线和插件卸载都触发同一清理路径。
  async function stream(link: Link, key: string, file: string, data: Input, response: ServerResponse) {
    if (!file) throw new ToolError('server')
    // 改帧率或控制权限会立即重连，留出旧流回收转发端口的时间。
    for (let i = 0; i < 12 && active.has(key); i++) await delay(100, undefined, { signal: link.signal })
    if (active.has(key)) throw new ToolError('busy')
    const fps = data.fps === 60 ? 60 : 30
    const side = data.side === 1920 ? 1920 : data.side === 960 ? 960 : 1280
    const id = randomUUID()
    const token = randomInt(1, 0x7fffffff).toString(16).padStart(8, '0')
    const path = '/data/local/tmp/flowx-' + token + '.jar'
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, link.signal])
    let video: Socket | undefined
    let control: Socket | undefined
    let port = 0
    const writable = data.control === true
    active.add(key)
    try {
      await link.run(['push', file, path], 30000)
      port = Number((await link.run(['forward', 'tcp:0', 'localabstract:scrcpy_' + token])).toString().trim())
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ToolError('mirror')
      const child = spawn(link.adb, [...link.target, 'shell', 'CLASSPATH=' + path, 'app_process', '/',
        'com.genymobile.scrcpy.Server', serverVersion, 'scid=' + token, 'audio=false', 'tunnel_forward=true',
        'control=' + writable, 'clipboard_autosync=false', 'power_on=false', 'send_device_meta=false',
        'send_stream_meta=false', 'send_frame_meta=true', 'send_dummy_byte=true', 'max_fps=' + fps,
        'max_size=' + side, 'video_codec=h264', 'video_bit_rate=6000000'], { signal, stdio: 'ignore' })
      child.once('error', () => controller.abort())
      child.once('close', () => controller.abort())
      for (let i = 0; i < 60 && !signal.aborted; i++) {
        video = await channel(port, signal, true).catch(() => undefined)
        if (video) break
        await delay(120, undefined, { signal })
      }
      if (!video) throw new ToolError('mirror')
      if (writable) {
        control = await channel(port, signal, false)
        control.resume()
        control.once('close', () => controller.abort())
        sessions.set(id, { key, socket: control, writable })
      }
      response.writeHead(200, { 'Content-Type': 'application/octet-stream', 'X-Android-Session': id,
        'X-Content-Type-Options': 'nosniff', 'X-Accel-Buffering': 'no' })
      response.flushHeaders()
      await pipeline(video, response, { signal })
    } finally {
      sessions.delete(id)
      video?.destroy()
      control?.destroy()
      controller.abort()
      if (Number.isInteger(port) && port > 0 && port <= 65535)
        await link.run(['forward', '--remove', 'tcp:' + port], 5000, 1, true).catch(() => {})
      await link.run(['shell', 'rm', '-f', path], 5000, 1, true).catch(() => {})
      active.delete(key)
    }
  }
  return { stream, send }
}

// 仅使用主机已安装的原生客户端。设备和 adb 路径与当前选中项一致。
export async function nativeWindow(program: string, serial: string, adb: string, signal: AbortSignal) {
  if (!program) throw new ToolError('native')
  await new Promise<void>((resolve, reject) => {
    const child = spawn(program, ['--serial=' + serial, '--no-audio', '--no-clipboard-autosync'],
      { signal, env: { ...process.env, ADB: adb }, stdio: 'ignore' })
    const timer = setTimeout(resolve, 1300)
    child.once('error', () => { clearTimeout(timer); reject(new ToolError('native')) })
    child.once('close', code => { clearTimeout(timer); if (code) reject(new ToolError('native')); else resolve() })
  })
}
