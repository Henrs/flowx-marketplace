import { h, row, button, message, request, useState, useRef, useEffect } from './model.js'

const names = { adb: 'ADB · Platform-Tools', aapt: 'APK 解析 · Build-Tools', mirror: '实时投屏 · scrcpy Server' }

export function Environment({ model, FilePicker }) {
  const env = model.environment.data
  const [accepted, accept] = useState(false)
  const [pick, select] = useState('')
  const [busy, wait] = useState(false)
  const [status, report] = useState('')
  const [pair, pairing] = useState('')
  const [code, pin] = useState('')
  const [address, connect] = useState('')
  const pending = useRef(null)
  useEffect(() => () => pending.current?.abort(), [])
  const missing = (env?.components ?? []).filter(item => !env[item.id] && (env.mac || item.id === 'mirror'))
  async function execute(work) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    wait(true)
    try {
      await work(controller.signal)
      report('操作完成，已刷新设备。')
    } catch (error) { report(message(error.message)) }
    finally {
      pending.current = null
      wait(false)
      model.environment.refresh()
      model.devices.refresh()
    }
  }
  const prepare = (ids, path) => execute(async signal => {
    for (const component of ids) {
      report(component === 'scan' ? '正在检测…' : '正在配置 ' + names[component] + '…')
      await request('setup', { component, path, accept: accepted }, signal)
    }
  })
  const wireless = operation => execute(async signal => {
    report('正在连接 ADB…')
    pin('')
    await request('wireless', { operation, address: operation === 'pair' ? pair : address,
      code: operation === 'pair' ? code : undefined }, signal)
  })
  const input = (title, value, change, type = 'text') => h('input', { value, type, autoComplete: 'off',
    placeholder: title, 'aria-label': title, disabled: busy, onChange: e => change(e.target.value) })
  return h('div', { className: 'at-stack' },
    h('div', { role: 'status' }, status || model.environment.error),
    h('article', null, row(h('h2', null, '本机组件'), button('重新检测', () => prepare(['scan']), busy)),
      (env?.components ?? []).map(({ id, file }) => h('div', { key: id, className: 'at-row' },
        h('strong', null, names[id]), h('small', null, env[id] || file),
        !env[id] && (env.mac || id === 'mirror') && button('下载', () => prepare([id]), busy || !accepted),
        !env[id] && (env.mac || id === 'mirror') && FilePicker && button('导入', () => select(id), busy || !accepted))),
      pick && FilePicker && h(FilePicker, { mode: 'file', caption: '选择对应版本的原始发布文件', onClose: file => {
        select(''); if (file) prepare([pick], file)
      } }),
      h('small', null, '优先复用已有 SDK。macOS 可直接配置，其他系统请先安装 Platform-Tools 和 Build-Tools。离线导入需使用上方对应版本的原始文件。'),
      missing.length > 0 && h('label', null, h('input', { type: 'checkbox', checked: accepted, disabled: busy,
        onChange: e => accept(e.target.checked) }), ' 我已阅读并同意所选组件的适用许可 ',
        h('a', { href: 'https://developer.android.com/studio/terms', target: '_blank', rel: 'noreferrer' }, 'Android SDK'), ' · ',
        h('a', { href: 'https://github.com/Genymobile/scrcpy/blob/v5.0.1/LICENSE', target: '_blank', rel: 'noreferrer' }, 'scrcpy')),
      missing.length > 0 && row(button('配置全部缺失组件', () => prepare(missing.map(item => item.id)), busy || !accepted, 'at-primary'))),
    h('article', null, h('h2', null, 'USB 连接'),
      h('p', null, '在手机开发者选项开启 USB 调试，用数据线连接并解锁手机，确认允许此电脑调试。未授权时请检查手机弹窗，离线时请重新连接。')),
    h('article', null, h('h2', null, '无线调试 · Android 11 及以上'),
      h('p', null, '手机与电脑连接同一可信网络。打开开发者选项中的无线调试，选择用配对码配对。已配对可直接连接。'),
      row(input('配对 IP:端口', pair, pairing), input('六位配对码', code, pin, 'password'),
        button('配对', () => wireless('pair'), busy || !env?.adb || !/^\d{6}$/.test(code))),
      h('small', null, '连接时请改用无线调试主页显示的地址，端口通常与配对端口不同。'),
      row(input('连接 IP:端口', address, connect), button('连接', () => wireless('connect'), busy || !env?.adb || !address),
        button('断开', () => wireless('disconnect'), busy || !env?.adb || !address))))
}
