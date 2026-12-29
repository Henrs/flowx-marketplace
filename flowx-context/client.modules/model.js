import { apiRequest } from '@flowx/client-modules/ui'
import { useEffect, useMemo, useState } from 'react'
import { projectTurn, replaceTurn } from './records.js'

const get = (path, signal) => apiRequest('/agent' + path, { signal, cache: 'no-store' })

function useReport(enabled, scope, revision) {
  const [report, set] = useState(null)
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(scope)) if (value !== '') params.set(key, String(value))
  const key = params.toString()
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const { signal } = controller
    get('/insights?' + key, signal).then(data => {
      if (!signal.aborted) set({ key, data })
    }).catch(error => {
      if (!signal.aborted) set(old => ({ key, data: old?.key === key ? old.data : null,
        error: error.status === 404 ? 'missingInsights' : 'error' }))
    })
    return () => controller.abort()
  }, [enabled, key, revision])
  return report?.key === key ? report : report?.data ? { data: report.data, pending: true } : null
}

export function useInsights() {
  const [tab, navigate] = useState('overview')
  const archived = tab === 'archive'
  const [scope, update] = useState({ days: 30, day: '', workflow: '', offset: 0, limit: 20 })
  const change = patch => update(old => ({ ...old, offset: 0, ...patch }))
  const [epoch, tick] = useState(0)
  const [preview, setPreview] = useState(null)
  const [query, search] = useState('')
  const [project, filter] = useState('')
  const [selected, select] = useState(null)
  const [catalog, setCatalog] = useState(null)
  const [history, setHistory] = useState(null)
  const [offline, disconnect] = useState(false)
  const [revision, reload] = useState(0)
  const id = selected?.id
  const refresh = () => reload(n => n + 1)
  const report = useReport(epoch > 0 && !id && tab === 'overview', { ...scope, project }, epoch)

  useEffect(() => {
    if (!report?.data || report.pending || report.error || !scope.offset) return
    if (scope.offset >= report.data.count) {
      const offset = Math.floor(Math.max(0, report.data.count - 1) / scope.limit) * scope.limit
      update(old => ({ ...old, offset }))
    }
  }, [report, scope.offset, scope.limit])

  useEffect(() => {
    let listing, snapshot, boundary, timer
    const pending = new Map()
    const path = id && '/chats/' + encodeURIComponent(id)
    async function previewHistory() {
      if (!path) return
      boundary?.abort()
      boundary = new AbortController()
      const { signal } = boundary
      try {
        const data = await get(path + '/history-preview', signal)
        if (!signal.aborted) setPreview({ id, data })
      } catch {
        if (!signal.aborted) setPreview({ id, data: { mode: 'unavailable' } })
      }
    }
    async function list() {
      listing?.abort()
      listing = new AbortController()
      const { signal } = listing
      try {
        const [data, archivedChats] = await Promise.all([get('', signal), archived ? get('/archive', signal) : null])
        if (signal.aborted) return
        const projects = new Map(data.projects.map(p => [p.id, p.name]))
        const chats = archivedChats ?? data.chats
        const rows = chats.map(chat => ({ ...chat, projectName: projects.get(chat.project) }))
        setCatalog({ archived, rows, projects })
        filter(value => projects.has(value) ? value : '')
        if (id && !rows.some(row => row.id === id)) {
          snapshot?.abort()
          setHistory(null)
          select(null)
        }
      } catch (error) {
        if (!signal.aborted) setCatalog(old => ({ ...(old?.archived === archived ? old : {}), archived, error: error.status === 404 ? 'unavailable' : 'error' }))
      }
    }
    async function read() {
      if (!id) return
      snapshot?.abort()
      snapshot = new AbortController()
      const { signal } = snapshot
      pending.clear()
      try {
        const data = await get(path, signal)
        if (signal.aborted) return
        const rows = data.turns.map(turn => projectTurn({ ...turn, ...pending.get(turn.id) }))
        setHistory({ id, rows })
      } catch {
        if (!signal.aborted) setHistory(old => ({ ...(old?.id === id ? old : {}), id, error: 'error' }))
      } finally {
        if (!signal.aborted) { snapshot = null; pending.clear() }
      }
    }
    function sync() {
      list(); read(); previewHistory()
      tick(n => n + 1)
    }
    function changed() {
      if (timer) return
      timer = window.setTimeout(() => {
        timer = null
        list()
        if (!id) tick(n => n + 1)
      }, 450)
    }
    const stream = window.EventSource && new EventSource('/api/agent/events')
    disconnect(!stream)
    const fallback = window.setTimeout(sync, stream ? 1200 : 0)
    if (stream) {
      stream.addEventListener('hello', () => {
        window.clearTimeout(fallback)
        disconnect(false)
        sync()
      })
      stream.addEventListener('refresh', event => {
        changed()
        if (id && JSON.parse(event.data)?.started === id) read()
      })
      stream.addEventListener('turn', event => {
        if (!id) return
        const { turn } = JSON.parse(event.data)
        if (turn?.chat !== id) return
        if (turn.status === 'completed') previewHistory()
        if (snapshot) pending.set(turn.id, turn)
        setHistory(old => old?.id === id && old.rows ? { ...old, rows: replaceTurn(old.rows, turn) } : old)
      })
      stream.onerror = () => disconnect(true)
    }
    return () => {
      window.clearTimeout(fallback); window.clearTimeout(timer)
      listing?.abort(); snapshot?.abort(); boundary?.abort(); stream?.close()
    }
  }, [archived, id, revision])

  const current = catalog?.archived === archived ? catalog : null
  const rows = useMemo(() => {
    const key = query.trim().toLowerCase()
    return current?.rows?.filter(chat => (!project || chat.project === project) &&
      (!key || [chat.title, chat.projectName].some(name => name?.toLowerCase().includes(key))))
  }, [current, project, query])
  const detail = history?.id === id ? history : null
  const chats = useMemo(() => new Map(current?.rows?.map(chat => [chat.id, chat])), [current])
  return { archived, tab, navigate, query, search, project, filter: value => { filter(value); change({ workflow: '' }) },
    scope, change, report, chats, rows, projects: current?.projects, preview: preview?.id === id ? preview?.data : null,
    selected: selected && (current?.rows?.find(chat => chat.id === id) ?? selected),
    open: (chat, turn) => { setHistory(null); setPreview(null); select(chat ? { ...chat, target: turn } : null) },
    target: selected?.target, turns: detail?.rows,
    offline, refresh, error: selected ? detail?.error : current?.error }
}
