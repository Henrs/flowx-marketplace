import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import { z } from '@flowx/sdk'
import { allowedAddress, parseFeed, feedUrl } from '../feed.mjs'
import { apply, feedReader, scheduleRefresh } from '../index.mjs'
import { apply as client } from '../client.js'

const base = 'https://example.org/news/'
const rss = `<rss version="2.0"><channel><title>科技新闻</title>
  <item><title>新工具</title><guid>1</guid><link>/a</link>
  <description><![CDATA[<p>Flowx &amp; RSS</p>]]></description><pubDate>Tue, 20 Oct 2026 12:00:00 GMT</pubDate></item>
  <item><title>重复</title><guid>2</guid><link>/a</link></item>
  <item><title>无链接</title><link>javascript:alert(1)</link></item></channel></rss>`
const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title>
  <entry xml:base="/posts/"><id>post</id><title>订阅更新</title><author><name>Li</name></author>
  <updated>2026-10-21T10:00:00Z</updated><link rel="self" href="self"/><link href="article"/></entry></feed>`

test('RSS and Atom handle markup, relative links, dates, invalid XML and unsafe targets', () => {
  const news = parseFeed(rss, base)
  assert.equal(news.items[0].summary, 'Flowx & RSS')
  assert.equal(news.items[0].url, 'https://example.org/a')
  assert.equal(news.items[2].url, '')
  const entry = parseFeed(atom, base).items[0]
  assert.equal(entry.url, 'https://example.org/posts/article')
  assert.equal(entry.author, 'Li')
  for (const bad of ['<html/>', '<rss>', '<!DOCTYPE rss><rss><channel/></rss>']) assert.throws(() => parseFeed(bad, base))
  for (const url of ['file:///etc/hosts', 'https://a:b@example.org/', 'http://127.1', 'http://[::1]', 'http://10.1.2.3',
    'http://[::ffff:127.0.0.1]/', 'https://198.18.1.2', 'http://169.254.169.254']) assert.throws(() => feedUrl(url))
  assert.equal(allowedAddress('198.18.1.2', 'example.org', true), true)
  assert.equal(allowedAddress('198.18.1.2', 'example.org', false), false)
  assert.equal(allowedAddress('192.168.0.2', 'example.org', true), false)
})

test('subscriptions survive reload, aggregate by date, honor filters and isolate a failed source', async () => {
  const data = new Map()
  const storage = { get: (key: string) => structuredClone(data.get(key)), set: data.set.bind(data), delete: data.delete.bind(data) }
  let offline = false, calls = 0
  const fetchFeed = async (url: string) => {
    calls++
    if (offline && url === base) throw new Error('offline')
    return parseFeed(url === base ? rss : atom, url)
  }
  const reader = feedReader(storage, fetchFeed)
  const signal = new AbortController().signal
  await reader.subscribe(base, signal)
  await assert.rejects(reader.subscribe(base, signal), /已订阅/)
  await reader.subscribe(base + 'posts', signal)
  const nodes = new Map()
  apply({ storage, on() {}, effect() {}, nodes: { z, register(node: any) { nodes.set(node.name, node) } }, server: { route() {} } })
  const latest = nodes.get('rss.latest')
  const input = latest.input.parse({ unreadOnly: true })
  const next = feedReader(storage, fetchFeed)
  const all = latest.output.parse(await next.latest(input, { signal }))
  assert.deepEqual(all.items.map((item: any) => item.title), ['订阅更新', '新工具', '无链接'])
  assert.equal(all.count, 3)
  next.mark([all.items[0].id], true)
  assert.equal((await next.latest(input, { signal })).items.length, 2)
  assert.equal(calls, 2, 'aggregating subscriptions only reads the cache')
  assert.equal(next.status().unread, 3)
  const one = nodes.get('rss.read')
  const single = await reader.single(one.input.parse({ url: base, keyword: 'flowx' }), { signal })
  assert.equal(one.output.parse(single).count, 1)
  offline = true
  await next.refresh(signal)
  const partial = await next.latest(input, { signal })
  assert.equal(partial.failed[0].error, 'offline')
  assert.equal(partial.count, 0)
  assert.equal(reader.snapshot().feeds[0].items.length, 3)
  next.remove(next.snapshot().feeds[0].id)
  assert.equal(reader.snapshot().feeds.length, 1)
})

const flush = () => new Promise(resolve => setImmediate(resolve))

function schedule(storage: Map<string, any>, reader: ReturnType<typeof feedReader>) {
  let ready: () => void, dispose: () => void
  scheduleRefresh({
    storage,
    on(name: string, listener: () => void) {
      assert.equal(name, 'flowx/host-ready')
      ready = listener
    },
    effect(start: () => () => void) { dispose = start() },
  }, reader)
  return { ready: ready!, dispose: dispose! }
}

test('only a running host refreshes at local midnight, once per day even on failure, reload or clock rollback', async t => {
  const start = new Date(2026, 11, 31, 23, 59, 59).getTime()
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const storage = new Map()
  let calls = 0
  const read = async () => {
    if (++calls === 2) throw new Error('offline')
    return parseFeed(calls === 1 ? rss : atom, base)
  }
  const reader = feedReader(storage, read)
  const signal = new AbortController().signal
  await reader.subscribe(base, signal)
  const probe = schedule(storage, reader)
  t.mock.timers.tick(1000)
  assert.equal(calls, 1, 'preflight never starts the timer')
  probe.dispose()
  t.mock.timers.setTime(start)
  const live = schedule(storage, reader)
  live.ready()
  live.ready()
  assert.equal(reader.autoRefresh(), true)
  t.mock.timers.tick(999)
  assert.equal(calls, 1)
  t.mock.timers.tick(1)
  await flush()
  assert.equal(calls, 2)
  assert.equal(reader.snapshot().feeds[0].error, 'offline')
  assert.equal(reader.status().unread, 3)
  assert.equal(storage.get('lastAutoDay'), 20270101)
  live.dispose()

  t.mock.timers.setTime(start)
  const reloaded = schedule(storage, feedReader(storage, read))
  reloaded.ready()
  t.mock.timers.tick(1000)
  t.mock.timers.tick(12 * 3600_000)
  await flush()
  assert.equal(calls, 2)
  reader.setAutoRefresh(false)
  assert.equal(feedReader(storage, read).autoRefresh(), false)
  assert.throws(() => reader.setAutoRefresh('false'), /自动刷新/)
  t.mock.timers.tick(12 * 3600_000)
  await flush()
  assert.equal(calls, 2)
  await reader.refresh(signal)
  assert.equal(calls, 3)
  assert.equal(reader.status().unread, 1)
  reader.setAutoRefresh(true)
  t.mock.timers.tick(24 * 3600_000)
  await flush()
  assert.equal(calls, 4)
  reloaded.dispose()
  t.mock.timers.tick(24 * 3600_000)
  assert.equal(calls, 4)
})

test('manual refresh shares the in-flight daily request and unload aborts it without losing cached articles', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 6, 14, 23, 59, 59).getTime() })
  const storage = new Map()
  let calls = 0
  const reader = feedReader(storage, async (_url: string, signal: AbortSignal) => {
    if (++calls === 1) return parseFeed(rss, base)
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  })
  const signal = new AbortController().signal
  await reader.subscribe(base, signal)
  const live = schedule(storage, reader)
  live.ready()
  t.mock.timers.tick(1000)
  const manual = reader.refresh(signal)
  assert.equal(calls, 2)
  assert.equal(reader.status().checkAfterMs, 2000)
  live.dispose()
  await assert.rejects(manual, { name: 'AbortError' })
  assert.equal(reader.snapshot().feeds[0].error, '')
  assert.equal(reader.status().unread, 3)
})

test('navigation badge precedes the page, tracks all sources and clears on read or disposal', async t => {
  const { window } = new JSDOM('<aside></aside><main></main>')
  const { document } = window
  Object.assign(globalThis, { document })
  const sidebar = document.querySelector('aside')!
  const now = new Date(2026, 11, 28, 22).getTime()
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now })
  const storage = new Map()
  let downloads = 0, refreshes = 0
  const reader = feedReader(storage, async (url: string) => {
    downloads++
    return parseFeed(url === base ? rss : atom, url)
  })
  const signal = new AbortController().signal
  await reader.subscribe(base + 'posts', signal)
  const old = reader.snapshot().feeds[0].id
  storage.get(old).updatedAt = 0
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
    paths.push(url)
    const body = JSON.parse(String(options.body || '{}'))
    if (url === '/api/rss/status') return Response.json(reader.status())
    if (url === '/api/rss/feeds') await reader.subscribe(body.url, signal)
    if (url === '/api/rss/refresh') {
      refreshes++
      await reader.refresh(signal)
    }
    if (url === '/api/rss/read') reader.mark(body.ids, body.read)
    if (url === '/api/rss/settings') reader.setAutoRefresh(body.autoRefresh)
    return Response.json(reader.snapshot())
  })
  let mount: any, dispose: any, badge: HTMLElement | null, reconnect: any
  client({
    shell: {
      registerPage({ id }: any, view: any) { assert.equal(id, 'rss'); mount = view },
      setPageBadge(id: string, next: HTMLElement | null) { assert.equal(id, 'rss'); badge = next },
    },
    on(name: string, listener: Function) { if (name === 'invalidate') reconnect = listener },
    effect(start: Function) { dispose = start() },
  })
  t.after(() => { dispose?.(); window.close(); Reflect.deleteProperty(globalThis, 'document') })
  await flush()
  assert.deepEqual(paths, ['/api/rss/status'])
  assert.equal(badge!.textContent, '1')
  assert.equal(badge!.getAttribute('aria-label'), '1 篇未读')
  const open = () => {
    const page = mount({ sidebar, closeSidebar() {} })
    document.querySelector('main')!.replaceChildren(page.node)
    return page
  }
  const page = open()
  await flush()
  t.mock.timers.tick(3600_000)
  await flush()
  assert.equal(refreshes, 0)
  assert.equal(downloads, 1)
  sidebar.querySelector('input')!.value = base
  sidebar.querySelector('form')!.requestSubmit()
  await flush()
  assert.equal(page.node.querySelector('h1').textContent, '科技新闻')
  assert.equal(page.node.querySelectorAll('article a').length, 2)
  assert.equal(badge!.textContent, '4')
  const search = page.node.querySelector('input')
  search.value = 'flowx'
  search.dispatchEvent(new window.Event('input'))
  assert.equal(page.node.querySelectorAll('article').length, 1)
  const action = page.node.querySelector('article button')
  const selected = sidebar.querySelector<HTMLButtonElement>('[aria-current]')!
  action.focus()
  page.node.scrollTop = 190
  sidebar.querySelector('nav')!.scrollTop = 42
  action.click()
  await flush()
  assert.equal(document.activeElement, action)
  assert.equal(badge!.textContent, '3')
  assert.equal(action.textContent, '标为未读')
  assert.equal(page.node.scrollTop, 190)
  assert.equal(sidebar.querySelector('nav')!.scrollTop, 42)
  selected.click()
  assert.equal(page.node.scrollTop, 190)
  assert.equal(search.value, 'flowx')
  page.node.querySelector('[aria-pressed]').click()
  assert.equal(page.node.querySelectorAll('article').length, 0)
  sidebar.querySelector<HTMLButtonElement>('nav button')!.click()
  page.node.querySelector('[data-read]').click()
  await flush()
  assert.equal(badge!, null)
  const toggle = sidebar.querySelector<HTMLButtonElement>('[role=switch]')!
  toggle.click()
  await flush()
  assert.equal(toggle.getAttribute('aria-checked'), 'false')
  assert.equal(reader.autoRefresh(), false)
  page.node.querySelector('[data-refresh]').click()
  await flush()
  assert.equal(refreshes, 1)
  assert.equal(downloads, 4)
  toggle.click()
  await flush()
  page.dispose()
  reader.mark([reader.snapshot().feeds[0].items[0].id], false)
  t.mock.timers.tick(3601_000)
  await flush()
  assert.equal(paths.at(-1), '/api/rss/status')
  assert.equal(badge!.textContent, '1')
  const again = open()
  await flush()
  assert.equal(refreshes, 1)
  assert.equal(downloads, 4)
  reader.remove(old)
  reconnect()
  await flush()
  assert.equal(badge!, null)
  assert.equal(again.node.querySelectorAll('article').length, 3)
  again.node.querySelector('article button').click()
  await flush()
  assert.equal(badge!.textContent, '1')
  again.dispose()
  dispose()
  dispose = undefined
  assert.equal(badge!, null)
  const requests = paths.length
  t.mock.timers.tick(2 * 86400_000)
  assert.equal(paths.length, requests)
})
