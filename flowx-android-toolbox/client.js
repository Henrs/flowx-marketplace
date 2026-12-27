import { createRoot } from 'react-dom/client'
import { tool } from './client.modules/icons.js'
import { Mirror } from './client.modules/mirror.js'
import { Environment } from './client.modules/environment.js'
import { button, choice, h, keyFor, label, message, row, stateName, useEffect, useQuery, useState, useToolbox } from './client.modules/model.js'
import { Apps } from './client.modules/apps.js'
import { Logs } from './client.modules/logs.js'
import { Captures, CaptureActions } from './client.modules/capture.js'
import { styles } from './client.modules/styles.js'

export const inject = []
const tabs = { mirror: '设备控制', overview: '设备概览', capture: '屏幕采集', apps: '应用管理', logs: 'Logcat', environment: '环境与连接' }
const titles = { screenshot: '截图', record: '录屏', install: '安装', manage: '应用操作' }
const stages = { starting: '准备中', recording: '录制中', stopping: '停止中', transfer: '取回文件',
  checking: '核对文件', installing: '安装中，请留意设备提示', launching: '正在启动' }

function Task({ job, model }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    if (job.done) return
    const timer = setInterval(() => tick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [job.done])
  const elapsed = Math.max(0, Math.floor((now - job.started) / 1000))
  const duration = job.action === 'record' && job.phase === 'recording' ? ' / ' + job.seconds : ''
  const result = job.error ? message(job.error) : job.done ? '完成' : stages[job.phase] + ' · ' + elapsed + duration + ' 秒'
  return h('div', { className: 'at-row' },
    h('span', { className: job.error ? 'at-danger' : '' }, job.serial + ' · ' + titles[job.action] + ' · ' + result),
    job.warning && h('small', null, message(job.warning)),
    job.canStop && (keyFor(job) !== model.selected || !['capture', 'overview'].includes(model.tab)) &&
      row(button('停止并保存', () => model.run('stop', { id: job.id }, job)),
        button('取消录屏', () => model.run('stop', { id: job.id, cancel: true }, job))))
}

function Overview({ model, blocked }) {
  const info = model.details.data ?? {}
  const app = info.foreground
  const recent = model.history.filter(item => item.serial === model.current.serial).length
  const metrics = [['厂商', info.brand], ['Android', info.android], ['API', info.api], ['CPU', info.cpu],
    ['分辨率', info.size], ['DPI', info.density], ['电量', info.battery && info.battery + '%'],
    ['总内存', info.memory && (Number(info.memory) / 1048576).toFixed(1) + ' GB']]
  return h('div', { className: 'at-stack' },
    h('article', null, row(h('h2', null, model.current.model), button('刷新详情', model.details.refresh)),
      model.details.error && h('small', null, model.details.error),
      h('div', { className: 'at-metrics' }, metrics.map(([name, value]) =>
        h('div', { key: name }, h('small', null, name), h('strong', null, value || '—'))))),
    h('article', null, row(h('h2', null, '前台应用'),
      button('重启应用', () => model.run('manage', { package: app, operation: 'restart' }),
        blocked || !model.apps.data?.packages.includes(app))),
      h('strong', null, app || '未识别前台应用'), h('small', null, 'Activity · ' + (info.activity || '—')),
      h('small', null, 'PID · ' + (info.pid || '—'))),
    row(button('查看采集历史 · ' + recent, () => model.navigate('capture')),
      button('安装 APK', () => model.navigate('apps')), button('查看日志', () => model.navigate('logs'))))
}

// 切换标签只隐藏工作区。更换设备时重建与连接绑定的表单，避免沿用旧确认和旧日志。
function Workspace({ model, FilePicker }) {
  const [opened, remember] = useState([])
  useEffect(() => { remember(list => list.includes(model.tab) ? list : [...list, model.tab]) }, [model.tab])
  const [showLogs, toggle] = useState(false)
  const live = model.tab === 'mirror'
  const blocked = model.active.some(job => job.serial === model.current?.serial)
  return h('div', { className: live ? 'at-live' : 'at-work', hidden: model.tab === 'capture' },
    live && model.environment.data && h(Mirror, { model, environment: model.environment.data, showLogs, toggle }),
    model.tab === 'overview' && h(Overview, { model, blocked }),
    (opened.includes('apps') || model.tab === 'apps') && h('div', { hidden: model.tab !== 'apps' }, model.current && h(Apps, { key: model.selected, model, FilePicker, blocked })),
    (opened.includes('logs') || model.tab === 'logs' || showLogs) && model.current && h(Logs, { key: model.selected, model, visible: model.tab === 'logs' || (live && showLogs) }))
}

function Toolbox({ manage, FilePicker }) {
  const model = useToolbox()
  const { current, tab, navigate } = model
  const record = model.active.find(job => job.action === 'record' && keyFor(job) === model.selected)
  const last = model.tasks.find(job => job.done && (!current || keyFor(job) === model.selected))
  const notice = model.notice || model.devices.error || model.jobs.error
  const choices = [['', '选择设备'], ...model.online.map(item => [keyFor(item), label(item)])]
  return h('section', { className: 'android-tools' },
    h('style', null, styles),

    h('header', { className: 'at-row' }, h('h1', null, 'Android 工具箱'),
      h('small', { className: 'at-online', 'data-online': model.online.length > 0 }, '在线 ' + model.online.length + ' / ' + model.list.length),
      choice('目标设备', model.selected || '', model.choose, choices),
      tool('refresh', '刷新设备', model.devices.refresh), manage && tool('manage', '管理', manage)),
    h('div', { className: 'at-row at-tabs' }, Object.entries(tabs).map(([id, title]) =>
      h('button', { key: id, 'aria-pressed': tab === id, onClick: () => navigate(id) }, title))),
    (notice || last) && h('div', { className: 'at-status', role: 'status' },
      notice ? h('div', { className: 'at-danger' }, notice, button('重试', () => {
        model.report(''); model.devices.refresh(); model.jobs.refresh()
      })) : h(Task, { job: last, model })),
    current && ['overview', 'capture'].includes(tab) && h(CaptureActions, { model, record }),
    (tab === 'environment' || (!model.environment.data?.adb && model.environment.data && !current && tab !== 'capture')) &&
      h(Environment, { model, FilePicker }),
    !current && tab !== 'capture' && tab !== 'environment' && model.environment.data?.adb && h('article', null, h('h2', null, '请选择已授权的设备'),
      h('p', null, '打开 USB 调试，解锁手机并允许这台电脑进行调试。连接变化后会自动刷新。'),
      model.list.map((item, index) => h('button', { key: index, disabled: item.state !== 'device',
        onClick: () => model.choose(keyFor(item)) }, label(item) + ' · ' + stateName(item.state)))),
    (current || (tab === 'mirror' && model.online.length > 0)) && tab !== 'environment' &&
      h(Workspace, { model, FilePicker }),
    h('div', { className: 'at-work', hidden: tab !== 'capture' }, tab === 'capture' && h(Captures, { model })),
    model.active.length > 0 && h('footer', { className: 'at-tasks' },
      model.active.map(job => h(Task, { key: job.id, job, model }))))
}

// 只注册 Apps 分类视图，避免在主导航重复占位。
export async function apply(ctx) {
  // 热加载版的 Apps 服务不暴露 checkLocal。用已有的本机探测完成首次登记，
  // 让分类侧栏在发布视图前取得状态。probe 保留用户手动断开的选择。
  await fetch('/api/apps/android-toolbox/probe', { method: 'POST', body: '{}',
    headers: { 'content-type': 'application/json', 'x-flowx-apps': '1' },
    signal: AbortSignal.timeout(4000) }).catch(() => {})
  function render({ manage }) {
    const node = document.createElement('div')
    node.className = 'at-application'
    const root = createRoot(node)
    root.render(h(Toolbox, { manage, FilePicker: ctx.get('filePicker') }))
    const dispose = ctx.effect(() => () => { root.unmount(); node.remove() })
    return { node, dispose, restoreOnReturn: true }
  }
  render.openOnConnect = true
  ctx.provide('apps.view.android-toolbox', render)
}
