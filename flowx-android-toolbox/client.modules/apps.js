import { button, choice, h, label, message, request, row, stamp, target, useEffect, useRef, useState } from './model.js'

const operations = { start: '启动', stop: '停止', restart: '重启', clear: '清除数据', uninstall: '卸载' }

// 浏览器不会提供本机绝对路径。每块独立编码，避免大包一次性进入 JSON 请求。
async function upload(file, destination, signal, progress) {
  const call = (action, data) => request(action, { ...destination, ...data }, signal)
  const { id } = await call('begin', typeof file === 'string' ? { path: file } : { name: file.name, size: file.size })
  try {
    if (typeof file !== 'string') {
      let offset = 0
      while (offset < file.size) {
        const bytes = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(String(reader.result).split(',')[1])
          reader.onerror = () => reject(new Error('upload'))
          reader.readAsDataURL(file.slice(offset, offset + 3 * 1024 * 1024))
        })
        const result = await call('chunk', { id, bytes, offset })
        offset = result.offset
        progress('传输中 ' + Math.round(100 * offset / file.size) + '%')
      }
    }
    progress('正在检查包名和版本…')
    return await call('inspect', { id })
  } catch (error) {
    void request('discard', { ...destination, id }).catch(() => {})
    throw error
  }
}

function Install({ model, FilePicker, blocked }) {
  const [path, edit] = useState('')
  const [pick, open] = useState(false)
  const [draft, preview] = useState(null)
  const [busy, progress] = useState('')
  const [error, fail] = useState('')
  const pending = useRef(null)
  const token = useRef('')
  const destination = target(model.current)
  function discard() {
    if (token.current) void request('discard', { ...destination, id: token.current }).catch(() => {})
    token.current = ''
    preview(null)
  }
  useEffect(() => () => {
    pending.current?.abort()
    if (token.current) void request('discard', { ...destination, id: token.current }).catch(() => {})
  }, [])

  async function prepare(file) {
    if (pending.current || draft || blocked) return
    const controller = new AbortController()
    pending.current = controller
    progress('准备安装包…')
    fail('')
    try {
      const result = await upload(file, destination, controller.signal, progress)
      if (!controller.signal.aborted) {
        token.current = result.id
        preview(result)
      }
    } catch (e) { if (!controller.signal.aborted) fail(message(e.message)) }
    finally { pending.current = null; progress('') }
  }
  async function install(launch) {
    if (busy || !draft) return
    progress('正在提交安装…')
    token.current = ''
    const accepted = await model.run('install', { id: draft.id, confirm: draft.package, launch })
    if (!accepted) void request('discard', { ...destination, id: draft.id }).catch(() => {})
    preview(null)
    progress('')
  }
  const locked = Boolean(busy || draft || blocked)
  return h('article', null,
    row(h('h2', null, '安装 APK'), h('small', null, '目标 · ' + label(model.current))),
    h('div', { className: 'at-drop', onDragOver: e => e.preventDefault(), onDrop: e => {
      e.preventDefault()
      const files = e.dataTransfer.files
      if (files.length === 1 && /\.apk$/i.test(files[0].name)) prepare(files[0])
      else fail(message('apk'))
    } }, '拖入一个 APK，或选择主机上的文件'),
    row(h('input', { disabled: locked, value: path, 'aria-label': 'APK 路径', placeholder: 'APK 绝对路径',
      onChange: e => edit(e.target.value) }),
      FilePicker && button('选择文件', () => open(true), locked),
      button('检查安装包', () => prepare(path), locked || !/\.apk$/i.test(path))),
    pick && FilePicker && h(FilePicker, { mode: 'file', caption: '选择 APK', onClose: file => {
      open(false)
      if (file) { edit(file); prepare(file) }
    } }),
    (busy || error) && h('div', { role: 'status' }, busy || error),
    draft && h('div', { className: 'at-confirm', role: 'group', 'aria-label': '安装确认' },
      h('strong', null, draft.name), h('div', null, draft.package + ' · ' + draft.version + ' (' + draft.code + ')'),
      h('small', null, (draft.size / 1048576).toFixed(2) + ' MB' + (draft.modified ? ' · ' + stamp(draft.modified) : '')),
      h('p', null, '将覆盖目标设备上的同包名应用，请确认来源可信。'),
      row(button('取消', discard, Boolean(busy)), button('确认安装', () => install(false), Boolean(busy || blocked)),
        button('安装并启动', () => install(true), Boolean(busy || blocked), 'at-primary'))))
}

export function Apps({ model, FilePicker, blocked }) {
  const [query, search] = useState('')
  const [selected, choose] = useState('')
  const [confirm, ask] = useState('')
  const list = (model.apps.data?.packages ?? []).filter(name => name.toLowerCase().includes(query.toLowerCase()))
  const pkg = list.includes(selected) ? selected : ''
  const run = operation => model.run('manage', { package: pkg, operation, confirm: confirm ? pkg : '' })
  return h('div', { className: 'at-stack' },
    h(Install, { model, FilePicker, blocked }),
    h('article', null, row(h('h2', null, '第三方应用'), button('刷新列表', model.apps.refresh, Boolean(confirm))),
      row(h('input', { value: query, placeholder: '搜索包名', 'aria-label': '搜索包名', disabled: Boolean(confirm),
        onChange: e => { search(e.target.value); choose('') } }),
        choice('目标应用', pkg, choose, [['', '选择应用 · ' + list.length], ...list.map(name => [name, name])], Boolean(confirm))),
      model.apps.error && h('small', null, model.apps.error),
      row(...Object.entries(operations).map(([op, title]) =>
        button(title, () => ['clear', 'uninstall'].includes(op) ? ask(op) : run(op),
          !pkg || blocked || Boolean(confirm), ['clear', 'uninstall'].includes(op) ? 'at-danger' : ''))),
      confirm && h('div', { className: 'at-confirm', role: 'group', 'aria-label': '确认应用操作' },
        h('strong', null, label(model.current)), h('div', null, selected),
        h('p', null, operations[confirm] + '会删除该应用的本机数据，无法撤销。'),
        row(button('取消', () => ask('')), button('确认' + operations[confirm], () => {
          run(confirm)
          ask('')
        }, !pkg || blocked, 'at-danger')))))
}
