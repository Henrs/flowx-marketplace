import { createElement as h, useState } from 'react'
import { labels as t } from './labels.js'
import { Distribution, Heading, Ring, compact, number, paint, rate } from './charts.js'

const tokens = row => row.measured ? `${row.partial ? '≥' : ''}${number(row.totalTokens)}` : t.none
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function Metrics({ entries }) {
  return h('div', { className: 'ci-stats' }, entries.map(([name, value, note, title]) =>
    h('div', { key: name, title }, h('span', null, name), h('strong', null, value), note && h('small', null, note))))
}

function OverviewStats({ data }) {
  const coverage = t.coverage(data.measured, data.turns)
  return h(Metrics, { entries: [
    [t.sessions, number(data.sessions), t.turnCount(data.turns)],
    [t.usage, data.measured ? `${data.partial ? '≥' : ''}${compact(data.totalTokens)}` : '—', coverage, tokens(data)],
    [t.outputTokens, data.measured ? compact(data.outputTokens) : '—', data.measured ? `${t.inputTokens} ${compact(data.inputTokens)}` : t.none, data.measured ? number(data.outputTokens) : t.none],
    [t.hit, rate(data), data.cacheInputTokens ? `${t.cached} ${compact(data.cachedInputTokens)}` : '—', t.hitHint],
    [t.tools, number(data.tools), t.activityCount], [t.failed, number(data.failed), t.turnCount(data.turns)],
  ] })
}

function dayButton(d, m) {
  const label = [t.dayInfo(d.day, d.sessions, d.turns, tokens(d)),
    d.measured && `${t.inputTokens} ${number(d.inputTokens)} · ${t.outputTokens} ${number(d.outputTokens)}`].filter(Boolean).join('\n')
  return { key: d.day, title: label, 'aria-label': label, 'aria-pressed': d.day === m.scope.day,
    onClick: () => m.change({ day: d.day === m.scope.day ? '' : d.day }) }
}

function Trend({ days, model }) {
  const maximum = Math.max(4, ...days.flatMap(d => [d.inputTokens, d.outputTokens]))
  const legend = h('div', { className: 'ci-line' }, ['inputTokens', 'outputTokens'].map(kind =>
    h('small', { key: kind }, h('i', { className: 'ci-dot', style: { background: paint(kind) } }), t[kind])))
  return h('section', { className: 'ci-card' }, h(Heading, { icon: 'usage', extra: legend }, t.trend),
    h('div', { className: 'ci-plot' },
      h('div', null, [1, .75, .5, .25, 0].map(f => h('small', { key: f }, compact(Math.round(maximum * f))))),
      h('div', { className: 'ci-trend' }, days.map(d => h('button', { ...dayButton(d, model), 'data-known': !!d.measured },
        ['inputTokens', 'outputTokens'].map(kind => h('i', { key: kind, style: { background: paint(kind), height: `${100 * d[kind] / maximum}%` } }))))),
      h('div', { className: 'ci-line' }, days.filter((d, i) => i === days.length - 1 || (i % Math.ceil(days.length / 7) === 0 && i < days.length - 2)).map(d => h('small', { key: d.day }, d.day.slice(5))))))
}

function Activity({ days, model }) {
  const [metric, set] = useState('sessions')
  const peak = Math.max(1, ...days.map(d => d[metric]))
  const start = days.length ? new Date(days[0].day + 'T00:00:00Z').getUTCDay() : 0
  const extra = h('div', { className: 'ci-seg' }, ['sessions', 'totalTokens'].map(key =>
    h('button', { key, 'aria-pressed': metric === key, onClick: () => set(key) }, key === 'sessions' ? t.chats : t.tokens)))
  return h('section', { className: 'ci-card ci-activity' }, h(Heading, { icon: 'heat', extra }, t.heat),
    h('div', { className: 'ci-heat' }, h('span', null), t.weekdays.map((day, i) => h('small', { key: day }, i % 2 ? day : '')),
      Array.from({ length: Math.ceil((days.length + start) / 7) }, (_, week) => {
        const offset = week * 7 - start
        const cells = Array.from({ length: 7 }, (_, i) => days[offset + i])
        const month = cells.find(d => d?.day.endsWith('-01')) ?? (!week && days[0])
        return h('div', { key: week, className: 'ci-week', style: { gridColumn: week + 2 } }, h('small', null, month ? t.month(Number(month.day.slice(5, 7))) : ''),
          cells.map((d, i) => d ? h('button', { ...dayButton(d, model), 'data-level': Math.ceil(d[metric] / peak * 4) }) : h('span', { key: i })))
      })),
    h('div', { className: 'ci-line ci-scale' }, t.low, [0, 1, 2, 3, 4].map(level => h('i', { key: level, 'data-level': level })), t.high))
}

function Ranking({ title, icon, rows, note }) {
  const max = rows.reduce((n, row) => Math.max(n, row.value), 1)
  return h('section', { className: 'ci-card ci-rank' }, h(Heading, { icon }, title), h('small', null, note),
    h('div', { className: 'ci-rank-rows fx-scroll' }, !rows.length && h('p', null, t.noActivity), rows.map((row, i) =>
      h(row.click ? 'button' : 'div', { key: row.key, title: row.title, onClick: row.click, 'aria-pressed': row.active,
        style: { '--tone': row.color ?? paint(['command', 'read', 'edit', 'search', 'web'][i % 5]), '--share': `${row.value / max * 100}%` } },
      h('i', { className: 'ci-dot' }), h('span', null, row.text), h('b', null, row.amount), h('small', null, row.note)))))
}

function Rankings({ data, model: m }) {
  const workflows = data.workflows.map(row => ({ key: row.workflow, title: `${row.workflow} · ${tokens(row)}`, text: row.workflow,
    value: row.totalTokens, amount: row.measured ? compact(row.totalTokens) : '—', note: t.runCount(row.runs),
    active: m.scope.workflow === row.workflow, click: () => m.change({ workflow: m.scope.workflow === row.workflow ? '' : row.workflow }) }))
  const runs = data.runs.map(row => ({ key: row.runId, title: `${row.workflow} · ${row.runId} · ${tokens(row)}`,
    text: `${row.workflow} · ${row.runId.slice(0, 6)}`, value: row.totalTokens, amount: row.measured ? compact(row.totalTokens) : '—',
    note: t.turnCount(row.turns), click: m.chats.has(row.chat) ? () => m.open(m.chats.get(row.chat), row.turn) : undefined }))
  const tools = data.tools.map(row => ({ key: row.name, text: t.kinds[row.name] ?? row.name, value: row.count,
    amount: `×${number(row.count)}`, note: `${(100 * row.count / data.totals.tools).toFixed(1)}%`, color: paint(row.name) }))
  return h('div', { className: 'ci-panels' }, h(Activity, { days: data.days, model: m }),
    h(Ranking, { title: t.workflows, icon: 'workflow', rows: workflows, note: t.workflowHint }),
    h(Ranking, { title: t.tools, icon: 'tools', rows: tools, note: t.toolSummary(tools.length, data.totals.tools) }),
    h(Ranking, { title: t.runs, icon: 'timeline', rows: runs, note: t.runHint }))
}

function ChatCard({ chat, row, open, archived }) {
  const parts = !row ? [] : row.measured ? [['inputTokens', row.inputTokens], ['outputTokens', row.outputTokens]] : [['turns', row.turns - row.failed], ['failed', row.failed]]
  return h(archived ? 'div' : 'button', { className: 'ci-card ci-chat', onClick: chat && !archived ? () => open(chat, row?.turn) : undefined,
    disabled: !chat }, h('span', { className: 'ci-line' }, h('b', null, chat?.title || t.untitled), chat && h('small', null, date.format(chat.updated))),
  h('span', { className: 'ci-tag' }, chat?.projectName || t.unbound),
  row && h('span', { className: 'ci-chat-stats' },
    h(Ring, { small: true, segments: parts, total: row.measured ? row.totalTokens : row.turns, caption: row.measured ? t.tokens : t.turns }),
    h('span', null, [[t.turns, row.turns], [t.tools, row.tools], [t.usage, tokens(row)]].map(([label, value]) =>
      h('span', { className: 'ci-line', key: label }, label, h('b', null, value))))),
  h('small', { className: 'ci-footer' }, [chat?.model || chat?.provider, chat?.workflowRun && t.workflow,
    row && t.coverage(row.measured, row.turns)].filter(Boolean).join(' · ')))
}

export function Sessions({ model: m, data }) {
  const [limit, show] = useState(40)
  const [sort, order] = useState('updated')
  const [query, search] = useState('')
  const { offset } = m.scope
  const needle = query.trim().toLowerCase()
  const matches = data?.chats.filter(row => {
    const chat = m.chats.get(row.id)
    return !needle || [chat?.title, chat?.projectName].some(name => name?.toLowerCase().includes(needle))
  })
  if (matches) matches.sort((a, b) => sort === 'updated' ? (m.chats.get(b.id)?.updated ?? 0) - (m.chats.get(a.id)?.updated ?? 0) : b[sort] - a[sort])
  const count = data?.count ?? m.rows?.length ?? 0
  return h('section', { className: 'ci-sessions' },
    h('div', { className: 'ci-line' }, h('h2', null, data ? t.related : t[m.tab]), h('small', null, count),
      h('input', { type: 'search', placeholder: data ? t.pageSearch : t.search, 'aria-label': data ? t.pageSearch : t.search,
        value: data ? query : m.query, onChange: e => (data ? search : m.search)(e.target.value) }),
      data && h('div', { className: 'ci-seg', title: t.pageSort }, ['updated', 'totalTokens', 'turns'].map(key =>
        h('button', { key, 'aria-pressed': key === sort, onClick: () => order(key) }, key === 'updated' ? t.latestUpdate : t[key])))),
    m.archived && h('p', null, t.archiveNote),
    h('div', { className: 'ci-cards' }, data ? matches.map(row => h(ChatCard, { key: row.id, chat: m.chats.get(row.id), row, open: m.open })) :
      m.rows?.slice(0, limit).map(chat => h(ChatCard, { key: chat.id, chat, archived: m.archived, open: m.open }))),
    !(data ? matches.length : count) && h('p', null, t.empty),
    !data && count > limit && h('button', { onClick: () => show(limit + 40) }, t.more),
    data && count > m.scope.limit && h('div', { className: 'ci-line' },
      h('button', { disabled: !offset, onClick: () => m.change({ offset: offset - m.scope.limit }) }, t.previous),
      t.page(1 + offset / m.scope.limit, Math.ceil(count / m.scope.limit)),
      h('button', { disabled: offset + m.scope.limit >= count, onClick: () => m.change({ offset: offset + m.scope.limit }) }, t.next)))
}

export function Overview({ model: m }) {
  const { report, scope, change } = m
  const data = report?.data
  const totals = data?.totals
  return h('div', { className: 'ci-wrap ci-overview' },
    (scope.day || scope.workflow) && h('div', { className: 'ci-line' },
      scope.day && h('button', { onClick: () => change({ day: '' }) }, scope.day, ' · ', t.clearDay),
      scope.workflow && h('button', { onClick: () => change({ workflow: '' }) }, scope.workflow, ' ×')),
    report?.error && h('p', { role: 'status' }, t[report.error]),
    !data && !report?.error && h('p', null, t.loading),
    data && h('div', { className: 'ci-wrap ci-overview', inert: !!report.pending, 'aria-busy': !!report.pending },
      h('div', { className: 'ci-charts' }, h(OverviewStats, { data: totals }), h(Trend, { days: data.days, model: m })),
      h('div', { className: 'ci-charts' }, h(Distribution, { usage: totals }),
        h(Distribution, { stats: { count: totals.tools, kinds: data.tools.map(row => [row.name, row.count]) } })),
      h(Rankings, { data, model: m }),
      h('small', null, [t.scope, totals.partial && t.incomplete(totals.partial), data.undated && t.undated(data.undated)].filter(Boolean).join(' · ')),
      h(Sessions, { data, model: m })))
}
