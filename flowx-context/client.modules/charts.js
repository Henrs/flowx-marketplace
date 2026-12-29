import { createElement as h, useLayoutEffect, useRef, useState } from 'react'
import { labels as t } from './labels.js'

const tones = { read: 'blue', list: 'ink', search: 'purple', command: 'accent', edit: 'green', web: 'red', image: 'muted', tool: 'blue', inputTokens: 'blue', outputTokens: 'green', cached: 'purple', failed: 'red', turns: 'blue' }
export const paint = kind => `var(--fx-${tones[kind] ?? 'muted'})`
export const number = value => value == null ? t.none : value.toLocaleString()
const formatter = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
export const compact = value => value == null ? '—' : formatter.format(value)
export const rate = data => data.cacheInputTokens ? `${(data.cachedInputTokens / data.cacheInputTokens * 100).toFixed(1)}%` : t.none

const paths = {
  usage: 'M3 5a9 3 0 1 0 18 0a9 3 0 1 0-18 0M3 5v14a9 3 0 0 0 18 0V5M3 12a9 3 0 0 0 18 0',
  tools: 'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z',
  heat: 'M3 18a10 10 0 1 1 18 0M12 15l5-6M11 15a1 1 0 1 0 2 0a1 1 0 1 0-2 0',
  history: 'M4 4h16v14H4zM8 4v14M10 21h4M12 18v3',
  workflow: 'M3 3h6v6H3zM15 15h6v6h-6zM6 9v6a3 3 0 0 0 3 3h6',
  timeline: 'M5 4v16M10 5h10M10 12h7M10 19h10M3 12h4',
}
export function Heading({ icon, children, extra }) {
  return h('div', { className: 'ci-line ci-heading' }, h('h2', null,
    h('svg', { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round', 'aria-hidden': true },
      h('path', { d: paths[icon] })), children), extra)
}

export function Ring({ segments, total, caption, active, hover, small }) {
  let offset = 0
  const parts = segments.filter(([, value]) => value > 0)
  const arcs = parts.map(([kind, value]) => {
    const size = value / total * 100
    const gap = parts.length > 1 ? Math.min(0.5, size / 2) : 0
    const angle = (offset + size / 2) * Math.PI / 50 - Math.PI / 2
    const shift = active === kind ? `translate(${Math.cos(angle)} ${Math.sin(angle)})` : undefined
    const arc = h('circle', { key: kind, cx: 21, cy: 21, r: 15.9155, fill: 'none', strokeWidth: 4,
      stroke: paint(kind), strokeDasharray: `${size - gap} ${100 - size + gap}`,
      strokeDashoffset: 25 - offset - gap / 2, transform: shift,
      onMouseEnter: () => hover?.(kind), onMouseLeave: () => hover?.(null) })
    offset += size
    return arc
  })
  return h('span', { className: small ? 'ci-ring ci-mini' : 'ci-ring', title: number(total) },
    h('svg', { viewBox: '0 0 42 42', 'aria-hidden': true }, arcs.length ? arcs :
      h('circle', { cx: 21, cy: 21, r: 15.9155, fill: 'none', strokeWidth: 4, stroke: 'var(--fx-border)' })),
    h('span', null, h('b', null, compact(total)), caption && h('small', null, caption)))
}

export function Distribution({ stats, usage }) {
  const [active, hover] = useState(null)
  const total = usage ? (usage.measured ? usage.totalTokens : null) : stats.count
  const segments = usage ? [['inputTokens', usage.inputTokens], ['outputTokens', usage.outputTokens]] : stats.kinds
  const labels = usage ? t : t.kinds
  const extra = usage ? h('small', { title: t.hitHint }, t.hit, ' ', rate(usage)) : null
  return h('section', { className: 'ci-card' },
    h(Heading, { icon: usage ? 'usage' : 'tools', extra }, usage ? t.tokenStats : t.composition),
    h('div', { className: 'ci-composition' },
      h(Ring, { segments, total, caption: usage ? t.tokens : t.tools, active, hover }),
      h('div', { className: 'ci-legend' }, !total && h('small', null, total == null ? t.none : usage ? t.zero : t.noTools),
        total > 0 && segments.map(([kind, n]) => h('div', { key: kind, onMouseEnter: () => hover(kind), onMouseLeave: () => hover(null) },
          h('i', { style: { background: paint(kind) } }), h('span', null, labels[kind] ?? t.activity, h('small', null, number(n))), h('b', null, `${(100 * n / total).toFixed(1)}%`))))),
    total > 0 && h('div', { className: 'ci-strip' }, segments.map(([kind, n]) => h('i', { key: kind, style: { flex: n, background: paint(kind) } }))))
}

export function Timeline({ rows, peak, index, choose }) {
  const [tokens, setTokens] = useState(() => rows.some(row => row.usage))
  const maximum = tokens ? rows.reduce((n, row) => Math.max(n, row.usage?.totalTokens ?? 0), 1) : peak
  const selected = useRef(null)
  useLayoutEffect(() => {
    const bar = selected.current
    if (!bar) return
    const container = bar.parentElement
    const bounds = container.getBoundingClientRect()
    const rect = bar.getBoundingClientRect()
    if (rect.left < bounds.left) container.scrollLeft += rect.left - bounds.left
    else if (rect.right > bounds.right) container.scrollLeft += rect.right - bounds.right
  }, [index, tokens])
  const start = Math.max(0, Math.floor(index / 24) * 24)
  const slice = rows.slice(start, start + 24)
  const extra = h('div', { className: 'ci-seg' },
    h('button', { 'aria-pressed': !tokens, onClick: () => setTokens(false) }, t.activityCount),
    h('button', { 'aria-pressed': tokens, onClick: () => setTokens(true) }, t.tokens))
  return h('section', { className: 'ci-card' }, h(Heading, { icon: 'timeline', extra }, t.timeline),
    h('div', { className: 'ci-bars' }, slice.map((row, i) => {
      const n = start + i
      const value = tokens ? row.usage?.totalTokens : row.count
      const label = tokens ? t.tokenBar(n + 1, value == null ? t.none : `${row.usage.partial ? '≥' : ''}${value}`) : t.bar(n + 1, row.count)
      return h('button', { key: row.id, ref: n === index ? selected : null, title: label, 'aria-label': label, 'aria-pressed': n === index,
        onClick: () => choose(row.id) }, h('small', null, compact(value)),
      h('i', { style: { height: `${(value ?? 0) / maximum * 65}%`, '--split': `${tokens && value ? row.usage.inputTokens / value * 100 : 100}%` },
        'data-status': row.status, 'data-known': value != null }), h('small', null, n + 1))
    })),
    h('div', { className: 'ci-line' }, h('small', null, `${start + 1}–${start + slice.length} / ${rows.length}`),
      h('button', { disabled: !start, onClick: () => choose(rows[start - 1].id) }, t.earlier),
      h('button', { disabled: start + 24 >= rows.length, onClick: () => choose(rows[start + 24].id) }, t.newest),
      h('button', { onClick: () => choose(null) }, t.latest)))
}
