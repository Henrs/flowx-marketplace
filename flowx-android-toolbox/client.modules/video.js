import { request, target } from './model.js'

// scrcpy 5.0.1 的帧头包含 64 位时间戳和大端长度。网络分块与视频帧没有对应关系。
export async function decodeVideo(stream, canvas, signal, ready) {
  const reader = stream.getReader()
  let decoder
  let config
  let packet = new Uint8Array(0)
  let failure
  const context = canvas.getContext('2d', { alpha: false })
  function draw(frame) {
    try {
      if (signal.aborted) return
      if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
        canvas.width = frame.displayWidth
        canvas.height = frame.displayHeight
      }
      context.drawImage(frame, 0, 0)
      ready()
    } finally { frame.close() }
  }
  function reset(bytes) {
    if (decoder && decoder.state !== 'closed') decoder.close()
    // 编码器在旋转或分辨率变化后重新发送 SPS/PPS，据此更新解码器。
    let codec = 'avc1.42E01F'
    for (let i = 3; i + 3 < bytes.length; i++) {
      if ((bytes[i] & 31) === 7 && bytes[i-1] === 1 && !bytes[i-2] && !bytes[i-3]) {
        codec = 'avc1.' + [...bytes.slice(i+1, i+4)].map(n => n.toString(16).padStart(2, '0')).join('')
        break
      }
    }
    decoder = new VideoDecoder({ output: draw, error: () => {
      failure = new Error('decoder')
      void reader.cancel().catch(() => {})
    } })
    decoder.configure({ codec, optimizeForLatency: true })
    config = bytes
  }
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read()
      if (done) throw failure ?? new Error('stream')
      if (packet.length) {
        const merged = new Uint8Array(packet.length + value.length)
        merged.set(packet)
        merged.set(value, packet.length)
        packet = merged
      } else packet = value
      while (packet.length >= 12) {
        const header = new DataView(packet.buffer, packet.byteOffset, 12)
        const count = header.getUint32(8)
        if (!count || count > 16 * 1024 * 1024) throw new Error('decoder')
        if (packet.length < count + 12) break
        const flags = packet[0]
        const timestamp = Number(header.getBigUint64(0) & ((1n << 61n) - 1n))
        let bytes = packet.subarray(12, count + 12)
        packet = packet.subarray(12 + count)
        if (flags & 64) { reset(bytes.slice()); continue }
        if (!decoder) throw new Error('decoder')
        if (config) {
          const data = new Uint8Array(config.length + bytes.length)
          data.set(config)
          data.set(bytes, config.length)
          bytes = data
          config = undefined
        }
        decoder.decode(new EncodedVideoChunk({ type: flags & 32 ? 'key' : 'delta', timestamp, data: bytes }))
      }
    }
  } finally {
    if (decoder && decoder.state !== 'closed') decoder.close()
    await reader.cancel().catch(() => {})
  }
}

// 旧 WebKit 仅展示低频只读预览，避免按错误的缩放比例向设备发送输入。
export async function preview(device, canvas, signal, ready) {
  while (!signal.aborted) {
    const blob = await request('preview', target(device), signal)
    const image = await createImageBitmap(blob)
    try {
      if (signal.aborted) return
      canvas.width = image.width
      canvas.height = image.height
      canvas.getContext('2d').drawImage(image, 0, 0)
      ready()
    } finally { image.close() }
    await new Promise(resolve => setTimeout(resolve, 450))
  }
}

// 串行提交，保留按下和抬起顺序；网络繁忙时只合并同一触点连续移动事件。
export function inputQueue(device, id, signal, failed) {
  const queue = []
  let busy = false
  async function flush() {
    if (busy || signal.aborted) return
    busy = true
    try {
      while (queue.length && !signal.aborted)
        await request('input', { ...target(device), id, events: queue.splice(0, 32) }, signal)
    } catch { if (!signal.aborted) failed() }
    finally { busy = false }
  }
  return event => {
    const tail = queue.at(-1)
    if (event.action === 2 && tail?.action === 2 && tail.pointer === event.pointer) queue.pop()
    if (queue.length >= 256) return failed()
    queue.push(event)
    void flush()
  }
}
