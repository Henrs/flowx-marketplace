export function toolKind(item) {
  if (item.type !== 'activity') return null
  if (item.tool) return 'tool'
  const kind = item.action?.type
  if (kind === 'compact' || kind === 'wait' || kind === 'retry') return null
  return kind ?? null
}

export function projectTurn(turn) {
  const items = [...new Map(turn.items.map(item => [item.id, item])).values()]
  const kinds = new Map()
  let count = 0
  for (const item of items) {
    const kind = toolKind(item)
    if (!kind) continue
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    count++
  }
  const { id, status, input, usage, startedAt, runId, callIndex } = turn
  return { id, status, input, usage, startedAt, runId, callIndex, items, changes: turn.changes ?? [], kinds, count }
}

export function replaceTurn(rows, turn) {
  const index = rows.findIndex(row => row.id === turn.id)
  if (index < 0) return rows
  const next = rows.slice()
  next[index] = projectTurn({ ...rows[index], ...turn })
  return next
}

export function summarize(rows) {
  const usage = { turns: rows.length, measured: 0, partial: 0, inputTokens: 0, outputTokens: 0,
    totalTokens: 0, cachedInputTokens: 0, cacheInputTokens: 0 }
  const kinds = new Map()
  const paths = new Set()
  let count = 0, failed = 0, peak = 1
  for (const row of rows) {
    if (row.usage) {
      usage.measured++
      if (row.usage.partial) usage.partial++
      for (const key of ['inputTokens', 'outputTokens', 'totalTokens']) usage[key] += row.usage[key]
      if (row.usage.cachedInputTokens != null) {
        usage.cachedInputTokens += row.usage.cachedInputTokens
        usage.cacheInputTokens += row.usage.inputTokens
      }
    }
    count += row.count
    peak = Math.max(peak, row.count)
    if (row.status === 'failed') failed++
    for (const file of row.changes) paths.add(file.path)
    for (const [kind, n] of row.kinds) kinds.set(kind, (kinds.get(kind) ?? 0) + n)
  }
  return { count, failed, peak, files: paths.size, usage, kinds: [...kinds].sort((a, b) => b[1] - a[1]) }
}

export function retention(row, preview) {
  if (preview?.mode !== 'messages') return null
  if (row.status !== 'completed' || row.input?.to != null) return 'notEligible'
  const match = preview.turns.find(turn => turn.id === row.id)
  if (!match) return 'excluded'
  return match.partial ? 'truncated' : 'included'
}
