import { glyph, tool } from './icons.js'
import { CaptureActions } from './capture.js'
import { button, choice, h, keyFor, label, message, request, row, target, useEffect, useRef, useState } from './model.js'
import { decodeVideo, inputQueue, preview } from './video.js'

const shortcuts = { Enter: 66, Escape: 4, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22,
  Backspace: 67, Delete: 112, Home: 122, End: 123, ' ': 62 }
const keys = [['back', '返回', 4], ['home', '主页', 3], ['recent', '最近任务', 187],
  ['power', '电源', 26], ['down', '音量 −', 25], ['up', '音量 +', 24]]

// 多台设备并排时，采集和独立窗口始终跟随所在画面。
function DeviceActions({ device, model, environment }) {
  const record = model.active.find(job => job.action === 'record' && keyFor(job) === keyFor(device))
  const scoped = { ...model, current: device, run: (action, options, item = device) => model.run(action, options, item) }
  return h('div', { className: 'at-actions' }, h('h2', null, '屏幕采集'),
    h(CaptureActions, { model: scoped, record }),
    environment.native && button('独立控制窗口', () => scoped.run('window')))
}

// 每张画面独立绑定序列号、连接和会话。离开控制页、切换连接或关闭画面时立刻释放流。
function Screen({ device, close, model, environment, showLogs, toggle }) {
  const canvas = useRef(null)
  const [settings, configure] = useState(false)
  const send = useRef(null)
  const pointers = useRef(new Map())
  const [fps, rate] = useState('30')
  const [side, resize] = useState('1280')
  const [control, enable] = useState(false)
  // 画布本身与显示图像等大，留白不接收触摸。旋转和窗口缩放都重新适配。
  useEffect(() => {
    const node = canvas.current
    const stage = node.parentElement
    function fit() {
      if (!node.width || !node.height) return
      const ratio = Math.min(stage.clientWidth / node.width, stage.clientHeight / node.height)
      node.style.width = Math.floor(node.width * ratio) + 'px'
      node.style.height = Math.floor(node.height * ratio) + 'px'
    }
    const bounds = new ResizeObserver(fit)
    const frames = new MutationObserver(fit)
    bounds.observe(stage)
    frames.observe(node, { attributeFilter: ['width', 'height'] })
    fit()
    return () => { bounds.disconnect(); frames.disconnect() }
  }, [])
  const [state, status] = useState('starting')
  const [attempt, retry] = useState(0)
  const [text, edit] = useState('')
  const [expanded, expand] = useState(false)
  const [compat, fallback] = useState(!environment.mirror || typeof VideoDecoder === 'undefined')
  const enabled = state === 'live' && control
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    const node = canvas.current
    let first = true
    let timer
    function stop(error) {
      if (signal.aborted) return
      status(error)
      controller.abort()
      send.current = null
    }
    function ready() {
      if (!first || signal.aborted) return
      first = false
      clearTimeout(timer)
      status('live')
    }
    async function begin() {
      status('starting')
      node.getContext('2d')?.clearRect(0, 0, node.width, node.height)
      timer = setTimeout(() => stop('timeout'), 20000)
      if (compat) return preview(device, node, signal, ready)
      const response = await request('mirror', { ...target(device), fps: Number(fps), side: Number(side), control }, signal)
      if (signal.aborted) return
      const id = response.headers.get('x-android-session')
      if (control && id) send.current = inputQueue(device, id, signal, () => stop('input'))
      await decodeVideo(response.body, node, signal, ready)
    }
    begin().catch(error => stop(error.name === 'NotSupportedError' ? 'decoder' : error.message))
    return () => {
      clearTimeout(timer)
      controller.abort()
      pointers.current.clear()
      send.current = null
    }
  }, [fps, side, control, attempt, compat])

  function key(code) { send.current?.({ kind: 'key', code }) }
  function paste(value) {
    if (!value) return
    if (new TextEncoder().encode(value).length > 8192) return model.report('单次粘贴最多 8192 字节。')
    send.current?.({ kind: 'paste', text: value })
  }
  function point(event) {
    const node = canvas.current
    const box = node.getBoundingClientRect()
    const { width, height } = node
    return { width, height, x: Math.min(width - 1, Math.max(0, Math.floor((event.clientX - box.left) * width / box.width))),
      y: Math.min(height - 1, Math.max(0, Math.floor((event.clientY - box.top) * height / box.height))) }
  }
  function touch(event, action) {
    if (!enabled || (action === 0 && event.button !== 0)) return
    const map = pointers.current
    if (action === 0) {
      const pointer = Array.from({ length: 10 }, (_, i) => i).find(id => ![...map.values()].includes(id))
      if (pointer === undefined) return
      map.set(event.pointerId, pointer)
      canvas.current.focus({ preventScroll: true })
      canvas.current.setPointerCapture(event.pointerId)
    }
    const pointer = map.get(event.pointerId)
    if (pointer === undefined) return
    event.preventDefault()
    send.current?.({ kind: 'touch', action, pointer, ...point(event) })
    if (action === 1) map.delete(event.pointerId)
  }
  // 使用非被动监听，避免控制手机时工作区同步滚动。
  useEffect(() => {
    if (!enabled) return
    const node = canvas.current
    function wheel(event) {
      event.preventDefault()
      send.current?.({ kind: 'scroll', ...point(event), up: event.deltaY < 0 })
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [enabled])
  function keyboard(event) {
    if (!enabled || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return
    if (Object.hasOwn(shortcuts, event.key)) key(shortcuts[event.key])
    else if (event.key.length === 1) paste(event.key)
    else return
    event.preventDefault()
  }
  const running = state === 'live' || state === 'starting'
  const record = model.active.find(job => job.action === 'record' && keyFor(job) === keyFor(device))
  const busy = model.active.some(job => job.serial === device.serial && job.action !== 'record')
  return h('article', { className: 'at-screen' + (expanded ? ' at-expanded' : '') },
    h('div', { className: 'at-caption' },
      h('strong', { title: label(device) }, device.model),
      !compat && button(control ? '切回只读' : '开启控制', () => enable(!control), state === 'starting', control ? 'at-controlling' : 'at-primary'),
      compat && h('small', null, '低频预览 · 只读'),
      h('div', { className: 'at-strip' },
        !compat && h('div', { className: 'at-keys' },
          ...keys.map(([name, title, code]) => tool(name, title, () => key(code), !enabled)),
          tool('rotate', '旋转', () => send.current?.({ kind: 'rotate' }), !enabled)),
        tool('camera', '截图', () => model.run('screenshot', {}, device), busy),
        record ? tool('stop', '停止并保存', () => model.run('stop', { id: record.id }, record), !record.canStop) :
          tool('record', '开始录屏（最长 180 秒）', () => model.run('record', { seconds: 180 }, device), busy),
        model.current && !expanded && tool('logs', showLogs ? '收起 Logcat' : '展开 Logcat', () => { model.choose(keyFor(device)); toggle(!showLogs) })),
      tool('manage', settings ? '收起设置' : '画面设置', () => configure(!settings)),
      tool(expanded ? 'shrink' : 'expand', expanded ? '退出全屏' : '全屏', () => { configure(false); expand(!expanded) }),
      tool('close', '结束投屏', close)),
    !running && row(h('span', { role: 'alert' }, message(state)), button('重连', () => retry(n => n + 1)),
      !compat && button('低频预览', () => { enable(false); fallback(true) })),
    h('div', { className: 'at-stage' },
      state === 'starting' && h('small', null, '正在连接设备…'),
      h('canvas', { ref: canvas, tabIndex: enabled ? 0 : -1, 'aria-label': '设备实时画面',
        style: { visibility: state === 'live' ? 'visible' : 'hidden', touchAction: enabled ? 'none' : 'auto' },
        onPointerDown: e => touch(e, 0), onPointerMove: e => touch(e, 2), onPointerUp: e => touch(e, 1),
        onPointerCancel: e => touch(e, 1), onLostPointerCapture: e => touch(e, 1), onKeyDown: keyboard,
        onPaste: e => { if (enabled) { e.preventDefault(); paste(e.clipboardData.getData('text/plain')) } },
        onContextMenu: e => { if (enabled) { e.preventDefault(); key(4) } } })),
    h('div', { className: 'at-rail', hidden: !settings },
      !compat && h('div', { className: 'at-controls' },
        h('h2', null, '设备控制'),
        h('div', { className: 'at-input' }, h('input', { placeholder: '写入手机剪贴板', 'aria-label': '发送到手机',
          value: text, disabled: !enabled, onChange: event => edit(event.target.value) }),
          tool('send', '粘贴到手机', () => { paste(text); edit('') }, !enabled || !text)),
        h('small', null, enabled ? '点击画面使用键盘，右键返回。' : '开启控制后可操作设备。')),
      h('div', { className: 'at-quality' }, h('h2', null, '画面设置'),
        !compat && row(choice('最大边长', side, resize, ['960','1280','1920'].map(n => [n, n + ' px'])),
          choice('最大帧率', fps, rate, [['30','30 FPS'],['60','60 FPS']]))),
      h(DeviceActions, { model, device, environment })))
}

export function Mirror({ model, environment, showLogs, toggle }) {
  const [open, change] = useState([])
  const current = model.current
  const id = model.selected
  useEffect(() => {
    if (model.devices.data) change(list => list.filter(key => model.online.some(item => keyFor(item) === key)))
  }, [model.devices.data])
  const devices = model.online.filter(item => open.includes(keyFor(item)))
  const start = button(environment.mirror ? '开始投屏' : '低频预览', () => change(list => [...list, id]),
    !current || open.includes(id) || open.length >= 3, 'at-primary')
  if (!devices.length) return h('article', { className: 'at-idle' },
    h('div', { className: 'at-welcome' }, glyph('phone', 42),
      h('h2', null, current?.model || '设备控制'),
      h('p', null, environment.mirror ? '默认只读，切换功能时结束投屏。' : '请在环境与连接中配置投屏组件。'),
      start, button('环境与无线连接', () => model.navigate('environment'))),
    current && h('div', { className: 'at-rail' }, h(DeviceActions, { model, device: current, environment })))
  return h('div', { className: 'at-mirrors' },
    current && !open.includes(id) && row(start, h('small', null, '最多同时查看三台设备')),
    h('div', { className: 'at-screens' }, devices.map(device => h(Screen, { device, key: keyFor(device), model, environment, showLogs, toggle,
      close: () => change(list => list.filter(item => item !== keyFor(device))) }))))
}
