import { createElement as h, useEffect, useRef, useState } from 'react'
export { h, useEffect, useRef, useState }

const messages = {
  setup: '组件配置失败，请检查网络、磁盘空间或使用对应版本离线导入。', checksum: '文件校验失败，已拒绝安装。',
  address: '请填写 IPv4 地址和端口。', pair: '请输入六位配对码。', wireless: '请检查同一网络、配对码及端口。',
  mirror: '投屏服务未就绪，请重连或尝试低频预览。', server: '请在环境中配置投屏组件。',
  native: '未能打开独立窗口，请检查本机 scrcpy。', decoder: '当前环境无法解码视频，请使用低频预览。',
  input: '控制连接已中断，请重新连接。',
  batch: '一次批量下载最多 512 MB，请分批选择。',
  missing: '找不到 adb，请检查 SDK 或主机 PATH。', invalid: '请从本机工作台重新操作。',
  disconnected: '设备已离线或重新连接，请重新选择。', devices: '无法识别 ADB 设备列表。',
  apk: '请选择有效的普通 APK 文件，最大 1 GB。', aapt: '无法读取包信息，请检查 SDK Build-Tools 中的 aapt。',
  install: '未确认安装结果，请核对设备提示及已安装版本。', busy: '同一设备有冲突的任务，请稍后重试。',
  capture: '采集失败，请检查设备录屏能力和可用空间。', failed: '操作未完成，请检查设备连接及授权。',
  timeout: '操作超时，请刷新后核对设备状态。', disk: '无法读写工作台数据目录，请检查权限和磁盘空间。',
  limit: '数据量超过限制，请缩小采集范围。', package: '请重新选择已安装的第三方应用。',
  confirm: '请重新核对目标应用。', launch: '找不到可启动的入口。', installedOnly: '已安装，但应用启动失败。',
  cancelled: '已取消录屏。', cleanup: '设备临时文件可能未清理。', duration: '录屏时长应为 1 到 180 秒。',
  stop: '设备未接受停止请求，请重试或等待自动结束。', archive: '无法打包，请检查 zip 命令和磁盘空间。',
  expired: '文件或任务已失效，请重新选择。', upload: '文件传输未完成，请重新拖入。',
  changed: 'APK 已改变，请重新选择并核对版本。', copy: '无法复制，请检查剪贴板权限或下载文件。',
  stream: '日志连接已中断，请重新开始。', VERSION_DOWNGRADE: 'APK 版本低于当前版本。',
  UPDATE_INCOMPATIBLE: '应用签名不一致，无法覆盖安装。', INSUFFICIENT_STORAGE: '设备存储空间不足。',
  USER_RESTRICTED: '设备限制安装或用户取消。', NO_MATCHING_ABIS: 'APK 不支持设备的 CPU 架构。',
  OLDER_SDK: '设备 Android 版本过低。', INVALID_APK: 'APK 无效。', TEST_ONLY: '安装包仅限测试。',
  MISSING_SPLIT: '缺少分包，请选择完整 APK。'
}
export const message = code => messages[code] || messages.failed
export const stamp = time => new Date(time).toLocaleString()
export const keyFor = item => JSON.stringify([item.serial, item.transport])
export const target = item => ({ serial: item.serial, transport: item.transport })
export const label = item => item.model === item.serial ? item.model : item.model + ' · ' + item.serial
export const stateName = state => ({ device: '在线', unauthorized: '请解锁授权', offline: '离线', no: '无权限' })[state] ?? state
export const button = (text, onClick, disabled = false, className = '') =>
  h('button', { type: 'button', onClick, disabled, className }, text)
export const choice = (title, value, change, entries, disabled = false) =>
  h('select', { 'aria-label': title, value, disabled, onChange: e => change(e.target.value) },
    entries.map(([id, text]) => h('option', { key: id, value: id }, text)))
export const row = (...items) => h('div', { className: 'at-row' }, ...items)

export async function request(action, body = {}, signal) {
  const response = await fetch('/api/android-toolbox/' + action, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-flowx-android': '1' },
    body: JSON.stringify(body)
  })
  if (!response.ok) {
    const result = await response.json().catch(() => ({}))
    throw new Error(result.problem || (response.status === 403 ? 'invalid' : 'failed'))
  }
  if (action === 'mirror') return response
  if (action === 'preview') return response.blob()
  if (action === 'logs') return response.body
  if (action === 'media') return response.blob()
  return response.json()
}

export function download(blob, filename) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

// 单个查询按完成时间调度，切换目标时取消旧请求。手动刷新与自动刷新共用同一入口。
export function useQuery(action, device, delay, enabled = true) {
  const [value, update] = useState(null)
  const [error, fail] = useState('')
  const [revision, refresh] = useState(0)
  const key = device ? keyFor(device) : ''
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let timer
    async function poll() {
      try {
        const result = await request(action, device ? target(device) : {}, controller.signal)
        if (!controller.signal.aborted) { update({ key, result }); fail('') }
      } catch (e) {
        if (!controller.signal.aborted) fail(message(e.message))
      } finally {
        if (delay && !controller.signal.aborted) timer = setTimeout(poll, delay)
      }
    }
    poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [key, action, delay, enabled, revision])
  return { data: value?.key === key ? value.result : null, error: enabled ? error : '', refresh: () => refresh(n => n + 1) }
}

// 每次动作都捕获当时连接，返回的任务通过主机状态查询恢复，页面无需一直打开。
export function useToolbox() {
  const environment = useQuery('environment', null, 0)
  const devices = useQuery('devices', null, 3000)
  const jobs = useQuery('state', null, 1200)
  const [selected, select] = useState(null)
  const [notice, report] = useState('')
  const submitted = useRef(new Set())
  const [tab, navigate] = useState('mirror')
  const list = devices.data?.devices ?? []
  const online = list.filter(item => item.state === 'device')
  const current = online.find(item => keyFor(item) === selected)
  useEffect(() => {
    if (selected === null && online.length === 1) select(keyFor(online[0]))
    else if (selected && devices.data && !current) select('')
  }, [devices.data, selected])
  const tasks = jobs.data?.tasks ?? []
  const history = jobs.data?.history ?? []
  const active = tasks.filter(job => !job.done)
  const details = useQuery('details', current, 10000, Boolean(current) && tab === 'overview')
  const apps = useQuery('packages', current, 0, Boolean(current) && ['mirror', 'overview', 'apps', 'logs'].includes(tab))
  const last = tasks.find(task => task.done && keyFor(task) === selected && ['install', 'manage'].includes(task.action))
  useEffect(() => {
    if (last) { apps.refresh(); details.refresh() }
  }, [last?.id])
  async function run(action, options = {}, item = current) {
    const id = item && JSON.stringify([keyFor(item), action, options.id])
    if (submitted.current.has(id)) return
    submitted.current.add(id)
    try {
      if (!item) throw new Error('disconnected')
      const result = await request(action, { ...target(item), ...options })
      report('')
      jobs.refresh()
      return result
    } catch (e) { report((item ? item.serial + ' · ' : '') + message(e.message)) }
    finally { submitted.current.delete(id) }
  }
  return { environment, devices, jobs, tasks, history, active, details, apps, online, list, current, selected, tab, navigate,
    notice, report, run, choose(key) { select(key); report('') } }
}
