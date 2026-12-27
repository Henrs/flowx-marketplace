import { button, choice, download, h, message, request, row, stamp, useEffect, useRef, useState } from './model.js'

export function CaptureActions({ model, record }) {
  const [seconds, change] = useState('180')
  const jobs = model.active.filter(item => item.serial === model.current.serial)
  const blocked = jobs.some(item => !['record', 'screenshot'].includes(item.action))
  return row(button('截图', () => { if (model.tab !== 'mirror') model.navigate('capture'); model.run('screenshot') },
    blocked || jobs.some(item => item.action === 'screenshot'), 'at-primary'),
    choice('最长录制时间', seconds, change, [5, 10, 15, 30, 60, 120, 180].map(n => [String(n), '最长 ' + n + ' 秒']), Boolean(record)),
    record ? button('停止并保存', () => model.run('stop', { id: record.id }, record), !record.canStop, 'at-primary') :
      button('开始录屏', () => { if (model.tab !== 'mirror') model.navigate('capture'); model.run('record', { seconds: Number(seconds) }) }, blocked),
    record && button('取消录屏', () => model.run('stop', { id: record.id, cancel: true }, record), !record.canStop))
}

// 只加载选中的媒体。更新列表时保持已有 URL 和视频播放位置，切换时释放旧资源。
function Viewer({ item }) {
  const [media, preview] = useState(null)
  const [result, report] = useState('')
  const dialog = useRef(null)
  useEffect(() => {
    if (!item) return
    const controller = new AbortController()
    let url
    request('media', { ids: [item.id] }, controller.signal).then(blob => {
      if (controller.signal.aborted) return
      url = URL.createObjectURL(blob)
      preview({ url, blob })
    }).catch(e => { if (!controller.signal.aborted) report(message(e.message)) })
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url) }
  }, [item?.id])
  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': media.blob })])
      report('截图已复制')
    } catch { report(message('copy')) }
  }
  const image = item?.ext === 'png'
  return h('div', { className: 'at-view' },
    h('div', { className: 'at-preview' }, !item ? '暂无采集记录' : !media ? result || '正在读取…' :
      image ? h('img', { src: media.url, alt: '设备截图', onDoubleClick: () => dialog.current.showModal() }) :
        h('video', { controls: true, src: media.url, 'aria-label': '设备录屏' })),
    row(button('下载', () => download(media.blob, 'android-' + item.time + '.' + item.ext), !media),
      image && button('复制图片', copy, !media), image && button('原图', () => dialog.current.showModal(), !media),
      h('small', { role: 'status' }, result)),
    image && media && h('dialog', { ref: dialog, className: 'at-original' },
      button('关闭', () => dialog.current.close()), h('img', { src: media.url, alt: '原尺寸截图' })))
}

export function Captures({ model }) {
  const [selected, select] = useState('')
  const [marked, mark] = useState([])
  const [asking, ask] = useState(null)
  const [busy, wait] = useState(false)
  const [scope, change] = useState('all')
  const items = model.history.filter(item => scope === 'all' || !model.current || item.serial === model.current.serial)
  const current = items.find(item => item.id === selected) ?? items[0]
  const ids = items.filter(item => marked.includes(item.id)).map(item => item.id)
  async function batch(remove) {
    wait(true)
    try {
      if (remove) {
        await request('delete', { ids: asking, confirmed: true })
        mark([])
        model.jobs.refresh()
      } else {
        const blob = await request('media', { ids })
        download(blob, 'android-' + Date.now() + '.' + (ids.length > 1 ? 'zip' : items.find(item => item.id === ids[0]).ext))
      }
      model.report('')
    } catch (error) { model.report(message(error.message)) }
    finally { wait(false); ask(null) }
  }
  return h('article', null,
    row(h('h2', null, '采集历史'), h('small', null, '保留 7 天，最多 100 项'),
      choice('采集范围', model.current ? scope : 'all', value => { change(value); mark([]); select('') },
        [['all', '全部设备'], ['device', '当前设备']], Boolean(asking || busy || !model.current))),
    row(button('最新', () => select('')), button(ids.length ? '取消选择' : '全选',
      () => mark(ids.length ? [] : items.map(item => item.id)), Boolean(busy || asking)),
      button('下载所选 (' + ids.length + ')', () => batch(false), Boolean(!ids.length || asking || busy)),
      button('删除', () => ask(ids), Boolean(!ids.length || asking || busy), 'at-danger')),
    asking && row('永久删除所选的 ' + asking.length + ' 项？', button('取消', () => ask(null), busy),
      button('确认删除', () => batch(true), busy, 'at-danger')),
    h('div', { className: 'at-gallery' },
      h(Viewer, { key: current?.id, item: current }),
      h('div', { className: 'at-history', 'aria-label': '历史记录' }, items.map(item =>
        h('div', { key: item.id, className: 'at-row' },
          h('input', { type: 'checkbox', checked: marked.includes(item.id), disabled: Boolean(busy || asking),
            'aria-label': '选择 ' + stamp(item.time), onChange: e => mark(e.target.checked ? [...marked, item.id] : marked.filter(id => id !== item.id)) }),
          h('button', { onClick: () => select(item.id), 'aria-pressed': item.id === current?.id },
            h('strong', null, item.ext.toUpperCase() + ' · ' + stamp(item.time)),
            h('small', null, item.serial + ' · ' + (item.size / 1048576).toFixed(1) + ' MB')))))))
}
