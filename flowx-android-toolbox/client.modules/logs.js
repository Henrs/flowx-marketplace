import { button, choice, download, h, message, request, row, stamp, target, useEffect, useQuery, useRef, useState } from './model.js'

// 保存采集时的进程名。进程重启或 PID 复用后，不重写已经显示的旧日志。
export function parseLine(line, processes, previous) {
  const fields = line.match(/^\d\d-\d\d\s+\S+\s+(\d+)\s+\d+\s+([VDIWEFA])\s+([^:]+):/)
  const pid = fields?.[1] ?? previous?.pid ?? ''
  return { line, pid, process: processes.get(pid) ?? (previous?.pid === pid ? previous.process : ''),
    level: fields?.[2] ?? previous?.level ?? '', tag: fields?.[3]?.trim() ?? previous?.tag ?? '' }
}

function useLogcat(device, visible) {
  const [mode, switchMode] = useState('all')
  const [live, start] = useState(false)
  const [paused, pause] = useState(false)
  const [status, report] = useState('')
  const [rows, render] = useState([])
  const processList = useQuery('processes', device, live ? 3500 : 0, visible)
  const processes = useRef(new Map())
  const buffer = useRef([])
  const snapshot = useRef(null)
  const clock = useRef(0)
  const [updated, time] = useState(0)
  useEffect(() => {
    const lines = processList.data?.processes?.split('\n') ?? []
    processes.current = new Map(lines.map(line => line.trim().split(/\s+/)).filter(([id]) => /^\d+$/.test(id)))
    for (const item of buffer.current) {
      if (!item.process && processes.current.has(item.pid)) item.process = processes.current.get(item.pid)
    }
    if (!paused) render(buffer.current.slice())
  }, [processList.data])

  function clear() {
    buffer.current = []
    render([])
    time(0)
    clock.current = 0
  }
  function add(lines) {
    const output = buffer.current
    for (const line of lines) {
      if (line) output.push(parseLine(line, processes.current, output.at(-1)))
    }
    if (output.length > 3000) output.splice(0, output.length - 3000)
    clock.current = Date.now()
  }
  function publish() { render(buffer.current.slice()); time(clock.current) }
  async function read() {
    snapshot.current?.abort()
    const controller = new AbortController()
    snapshot.current = controller
    report('读取中…')
    processList.refresh()
    try {
      const result = await request('snapshot', { ...target(device), mode }, controller.signal)
      if (controller.signal.aborted) return
      clear()
      add(result.logs.split(/\r?\n/))
      publish()
      report('')
    } catch (e) { if (!controller.signal.aborted) report(message(e.message)) }
  }
  useEffect(() => {
    if (!visible) { start(false); pause(false); report(''); return }
    return () => snapshot.current?.abort()
  }, [visible, mode])
  useEffect(() => {
    if (!live || !visible) return
    snapshot.current?.abort()
    const controller = new AbortController()
    const { signal } = controller
    async function follow() {
      const stream = await request('logs', { ...target(device), mode }, signal)
      const reader = stream.getReader()
      const decoder = new TextDecoder()
      let rest = ''
      while (!signal.aborted) {
        const { value, done } = await reader.read()
        if (signal.aborted) break
        if (done) throw new Error('stream')
        const lines = (rest + decoder.decode(value, { stream: true })).split(/\r?\n/)
        rest = lines.pop() ?? ''
        if (rest.length > 65536) rest = ''
        if (lines.length) add(lines)
      }
    }
    follow().catch(error => {
      if (!signal.aborted) { publish(); report(message(error.message)); start(false); pause(false) }
    })
    return () => controller.abort()
  }, [live, visible, mode])
  // 暂停只冻结视图，采集仍保留最新的 3000 行。限制高频输出导致的渲染压力。
  useEffect(() => {
    if (!live || paused) return
    let previous = -1
    const timer = setInterval(() => {
      if (previous !== clock.current) { previous = clock.current; publish() }
    }, 350)
    return () => clearInterval(timer)
  }, [live, paused])
  return { rows, mode, live, paused, pause, updated, status: status || processList.error,
    clear() { snapshot.current?.abort(); clear(); report('') }, read,
    change(value) { clear(); report(''); switchMode(value) },
    toggle() {
      if (live) publish()
      else { clear(); processList.refresh() }
      report('')
      start(!live)
      pause(false)
    } }
}

export function Logs({ model, visible }) {
  const log = useLogcat(model.current, visible)
  const [app, scope] = useState('')
  const [pid, byPid] = useState('')
  const [tag, byTag] = useState('')
  const [query, search] = useState('')
  const [level, severity] = useState('V')
  const [follow, tail] = useState(true)
  const output = useRef(null)
  const shown = log.rows.filter(item =>
    (!app || item.process === app || item.process.startsWith(app + ':') || (log.mode === 'anr' && item.line.includes(',' + app + ','))) &&
    (!pid || pid === item.pid) && item.tag.toLowerCase().includes(tag.toLowerCase()) &&
    (level === 'V' || 'VDIWEFA'.indexOf(item.level) >= 'VDIWEFA'.indexOf(level)) &&
    item.line.toLowerCase().includes(query.toLowerCase()))
  const text = shown.map(item => item.line).join('\n')
  useEffect(() => {
    const node = output.current
    if (visible && follow && node) node.scrollTop = node.scrollHeight
  }, [text, follow, visible])
  const field = (title, value, edit) => h('input', { placeholder: title, 'aria-label': title, value,
    onChange: e => edit(e.target.value) })
  return h('article', { className: 'at-log', hidden: !visible },
    row(h('h2', null, 'Logcat'), choice('日志缓冲区', log.mode, log.change,
      [['all', '常规日志'], ['crash', '崩溃日志'], ['anr', 'ANR 事件']], log.live),
      button(log.live ? '停止' : '实时读取', log.toggle, false, 'at-primary'),
      button(log.paused ? '继续' : '暂停', () => log.pause(!log.paused), !log.live),
      button('最近 500 条', log.read, log.live), button('清空视图', log.clear),
      button('导出筛选结果', () => download(new Blob([text], { type: 'text/plain' }), 'logcat-' + Date.now() + '.txt'), !text)),
    row(choice('应用', app, scope, [['', '全部应用'], ...(model.apps.data?.packages ?? []).map(name => [name, name])]),
      field('PID', pid, byPid), field('Tag', tag, byTag),
      choice('最低等级', level, severity, ['Verbose', 'Debug', 'Info', 'Warn', 'Error', 'Fatal'].map(name => [name[0], name])),
      field('搜索关键词', query, search)),
    row(h('small', null, log.status || ((log.paused ? '暂停显示' : log.live ? '实时' : '已停止') + ' · ' +
      shown.length + ' / ' + log.rows.length + (log.updated ? ' · ' + stamp(log.updated) : ''))),
      h('label', null, h('input', { type: 'checkbox', checked: follow, onChange: e => tail(e.target.checked) }), ' 自动滚动')),
    h('pre', { ref: output, tabIndex: 0, 'aria-label': '设备日志',
      onScroll: e => {
        const node = e.currentTarget
        if (follow && node.scrollTop + node.clientHeight < node.scrollHeight - 24) tail(false)
      } }, text || (log.rows.length ? '没有匹配的日志。已退出进程可能只能按 PID 筛选。' : '日志可能含敏感信息，按需读取，导出前请脱敏。')))
}
