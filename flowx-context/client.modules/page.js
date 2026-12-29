import { createElement as h, useMemo, useState } from 'react'
import { Distribution, Timeline, Heading, number, paint } from './charts.js'
import { useInsights } from './model.js'
import { retention, summarize, toolKind } from './records.js'
import { Overview, Metrics, Sessions } from './overview.js'
import { labels as t } from './labels.js'
import { css } from './style.js'

const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function Filters({ model: m }) {
  return h('div', { className: 'ci-line ci-filters' },
    h('div', { className: 'ci-seg' }, ['overview', 'chats', 'archive'].map(value => h('button', { key: value,
      'aria-pressed': m.tab === value, onClick: () => m.navigate(value) }, t[value]))),
    h('select', { 'aria-label': t.project, value: m.project, onChange: e => m.filter(e.target.value) },
      h('option', { value: '' }, t.project), Array.from(m.projects ?? [], ([id, name]) => h('option', { key: id, value: id }, name))),
    m.tab === 'overview' && h('div', { className: 'ci-seg' }, [1, 7, 30, 90].map(days => h('button', { key: days,
      'aria-pressed': m.scope.days === days, onClick: () => m.change({ days, day: '' }) }, days === 1 ? t.today : t.range(days)))))
}

function Entry({ item }) {
  const kind = toolKind(item)
  const label = t.kinds[kind] ?? (item.type === 'user' ? t.input : t[item.type] ?? t.activity)
  const summary = [label, item.tool?.name, item.action?.target, t.status[item.status],
    item.exitCode != null && `${t.exit} ${item.exitCode}`].filter(Boolean).join(' · ')
  const [expanded, toggle] = useState(false)
  const tone = paint(kind ?? (item.type === 'user' ? 'edit' : item.type === 'message' ? 'read' : 'search'))
  return h('details', { style: { '--tone': tone }, onToggle: e => toggle(e.currentTarget.open) },
    h('summary', null, h('i', { className: 'ci-dot', style: { background: tone } }), summary),
    expanded && h('div', null,
      item.text && h('pre', null, item.text),
      item.action?.path && h('pre', null, item.action.path),
      item.tool?.result && h('pre', null, t.result, '\n', item.tool.result),
      item.detail && h('pre', null, t.output, '\n', item.detail)))
}

function History({ rows, preview, choose }) {
  if (!preview) return h('p', null, t.loading)
  if (preview.mode !== 'messages') return h('small', null, preview.mode === 'provider' ? t.provider : t.unknown)
  const first = rows.findIndex(row => row.id === preview.turns[0]?.id)
  return h('section', { className: 'ci-card' },
    h(Heading, { icon: 'history' }, t.history),
    h('div', { className: 'ci-line ci-budget' }, h('strong', null, number(preview.used)), h('small', null, '/ ', number(preview.limit)),
      h('b', null, `${(100 * preview.used / preview.limit).toFixed(1)}%`)),
    h('progress', { value: preview.used, max: preview.limit, 'aria-label': t.budget }),
    h('small', null, t.budget), h('p', null, t.kept(preview.retained, preview.total, preview.maxTurns)),
    h('small', null, t.keptHint),
    first >= 0 && h('div', { className: 'ci-line ci-modes' },
      h('button', { onClick: () => choose(rows[first].id) }, t.boundary(first + 1))))
}

function TurnUsage({ usage }) {
  if (!usage) return h('small', null, t.turnUsage, ' · ', t.none)
  const entries = [[t.tokens, usage.totalTokens], [t.inputTokens, usage.inputTokens], [t.outputTokens, usage.outputTokens],
    [t.cached, usage.cachedInputTokens], [t.reasoning, usage.reasoningOutputTokens],
    [t.lastInput, usage.lastInputTokens], [t.window, usage.modelContextWindow]]
  return h('div', { className: 'ci-line ci-values' }, usage.partial && h('b', null, t.partial),
    entries.filter(([, value]) => value != null).map(([name, value]) => h('span', { key: name }, name, ' ', h('b', null, number(value)))))
}

function Turn({ row, ordinal, preview }) {
  const [limit, show] = useState(50)
  const [view, setView] = useState('details')
  const state = retention(row, preview)
  const kept = preview?.turns?.find(turn => turn.id === row.id)
  const items = row.items.filter(item => view === 'details' || (view === 'commands' ? toolKind(item) === 'command' :
    ['read', 'list', 'edit', 'search', 'image'].includes(toolKind(item))))
  return h('section', { className: 'ci-card' },
    h('div', { className: 'ci-line' }, h('h2', null, t.turn(ordinal)),
      row.startedAt != null && h('small', null, date.format(row.startedAt)),
      state && h('small', { className: 'ci-tag' }, t[state], kept && ' · ' + t.units(number(kept.units))),
      h('small', { 'data-status': row.status }, t.status[row.status])),
    row.runId && h('small', null, t.run, ' · ', row.runId, ' · ', t.step, ' ', row.callIndex),
    h(TurnUsage, { usage: row.usage }),
    h('div', { className: 'ci-seg ci-modes' }, ['details', 'filesTab', 'commands'].map(key =>
      h('button', { key, 'aria-pressed': view === key, onClick: () => { setView(key); show(50) } }, t[key]))),
    view === 'details' && row.input && h(Entry, { item: { type: 'user', text: [row.input.text, row.input.images?.length ? t.images(row.input.images.length) : ''].filter(Boolean).join('\n') } }),
    !items.length && view !== 'details' && !(view === 'filesTab' && row.changes.length) && h('p', null, t.noMatch),
    items.slice(0, limit).map(item => h(Entry, { key: item.id, item })),
    items.length > limit && h('button', { onClick: () => show(limit + 50) }, t.more),
    view !== 'commands' && row.changes.length > 0 && h('details', null, h('summary', null, t.changes, ' · ', row.changes.length),
      row.changes.map((file, i) => h('pre', { key: i }, file.path, `  +${file.added} −${file.removed}`))))
}

function Details({ rows, preview, target }) {
  const [picked, choose] = useState(target)
  const stats = useMemo(() => summarize(rows), [rows])
  const found = picked ? rows.findIndex(row => row.id === picked) : -1
  const index = found < 0 ? rows.length - 1 : found
  if (!rows.length) return h('p', null, t.noTurns)
  return h('div', { className: 'ci-wrap' },
    h('section', { className: 'ci-card ci-summary' },
      h(Heading, { icon: 'usage', extra: h('small', null, t.sessionUsage, ' · ', t.coverage(stats.usage.measured, rows.length),
        stats.usage.partial ? ' · ' + t.incomplete(stats.usage.partial) : '') }, t.contextStats),
      h(Metrics, { entries: [[t.turns, rows.length], [t.tools, stats.count], [t.files, stats.files], [t.failed, stats.failed],
        [t.inputTokens, stats.usage.measured ? number(stats.usage.inputTokens) : '—'], [t.outputTokens, stats.usage.measured ? number(stats.usage.outputTokens) : '—']] })),
    h('div', { className: 'ci-charts' }, h(Distribution, { usage: stats.usage }), h(Distribution, { stats })),
    h('div', { className: 'ci-charts ci-detail' }, h('div', { className: 'ci-stack' },
      h(History, { rows, preview, choose }), h(Timeline, { rows, peak: stats.peak, index, choose })),
      h(Turn, { key: rows[index].id, row: rows[index], ordinal: index + 1, preview })))
}

export function Insights() {
  const m = useInsights()
  return h('div', { className: 'ci-root' }, h('style', null, css),
    h('header', { className: 'ci-line' },
      m.selected && h('button', { onClick: () => m.open(null) }, t.back),
      h('h1', null, m.selected ? m.selected.title || t.untitled : t.title),
      !m.selected && h(Filters, { model: m }),
      h('button', { onClick: m.refresh }, m.error ? t.retry : t.refresh)),
    (m.error || m.offline) && h('p', { role: 'status' }, m.error ? t[m.error] : t.offline),
    h('section', { className: 'ci-scroll fx-scroll', hidden: !!m.selected },
      h('div', { className: 'ci-wrap' }, m.tab === 'overview' ? h(Overview, { model: m }) : m.rows ? h(Sessions, { model: m }) : !m.error && h('p', null, t.loading))),
    m.selected && h('section', { className: 'ci-scroll fx-scroll', key: m.selected.id },
      m.turns ? h(Details, { rows: m.turns, preview: m.preview, target: m.target }) : !m.error && h('p', null, t.loading)))
}
