import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { makeTempDir } from '../../../flowx/tests/helpers.ts'
import { hostFor } from '../../../flowx/tests/host-helpers.ts'
import { defaultRepository } from '../../../flowx/packages/marketplace/src/catalog.ts'
import { inspectFiles, readSource } from '../../../flowx/packages/marketplace/src/publication.ts'

const source = join(import.meta.dirname, '..')
const name = 'flowx-tmm'
const nodes = ['tmm.send', 'tmm.card', 'tmm.receive']

test('one marketplace install adds the TMM connector, editors and three external nodes', async t => {
  const repo = makeTempDir('tmm-market-')
  const listing = readFileSync(join(source, '..', 'listings', name + '.json'), 'utf8')
  const snapshot = inspectFiles(readSource(source), [], true)
  assert.equal(snapshot.name, name)
  assert.deepEqual(snapshot.platforms, ['macos-arm64'])
  assert.deepEqual(JSON.parse(listing).platforms, snapshot.platforms)
  assert.equal(snapshot.version, JSON.parse(listing).version)
  cpSync(source, join(repo, name), { recursive: true })
  writeFileSync(join(repo, 'index.jsonl'), listing)
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo })
  git('init', '-q', '-b', 'main')
  git('add', name, 'index.jsonl')
  git('-c', 'user.name=Flowx', '-c', 'user.email=test@example.com', 'commit', '-qm', 'TMM fixture')
  const original = defaultRepository.url
  defaultRepository.url = pathToFileURL(repo).href
  t.after(() => { defaultRepository.url = original })
  const h = await hostFor(t, { enabledPlugins: null })
  const app = async () => (await (await h.url('/api/apps?local=1')).json()).find((a: any) => a.id === 'tmm')
  assert.equal(await app(), undefined)
  const request = async (action: string, body?: unknown) => {
    const res = await h.url('/api/marketplace/repositories/flowx/' + action, body ? { method: 'POST', body } : {})
    const result = await res.json()
    assert.equal(res.status, 200, JSON.stringify(result.error))
    return result
  }
  const { plugins, revision } = await request('plugins')
  assert.equal(plugins.length, 1)
  assert.match(plugins[0].image, /^data:image\/png/)
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    assert.match(plugins[0].platformError, /macos-arm64/)
    for (const action of ['preview', 'install']) {
      const response = await h.url('/api/marketplace/repositories/flowx/' + action, { method: 'POST', body: { name, revision } })
      assert.equal(response.status, 409)
      assert.equal((await response.json()).error.code, 'UNSUPPORTED_PLATFORM')
    }
    assert.equal(await app(), undefined)
    return
  }
  assert.equal(plugins[0].platformError, undefined)
  const preview = await request('preview', { name, revision })
  assert.deepEqual(preview.registrations.nodes, nodes)
  assert.deepEqual(preview.registrations.clientServices, ['apps.view.tmm', 'workbench.nodes.flowx-tmm'])
  const result = await request('install', { name, revision, fingerprint: preview.fingerprint })
  assert.equal(result.hotReloaded, true)
  assert.equal(result.restartRequired, false)
  const tmm = await app()
  assert.equal(tmm.category, '即时通讯')
  assert.equal(tmm.qr, true)
  assert.equal((await h.url(tmm.icon)).status, 200)
  assert.equal((await h.url('/flowx/client/flowx-tmm.js')).status, 200)
  for (const type of nodes) {
    const entry = h.host.ctx.nodes.entry(type)!
    assert.equal(entry.plugin, name)
    assert.equal(entry.builtin, false)
    assert.equal(entry.definition.requiresApp, 'tmm')
  }
  const graph = { nodes: [
    { id: 'at', type: 'tmm.send', config: { chatId: 'group', messageType: 'at', members: [] } },
    { id: 'dynamic', type: 'tmm.send', config: { chatId: 'group', messageType: '{{input.type}}' } },
    { id: 'card', type: 'tmm.card', config: { chatId: 'group', html: 'hello' } },
    { id: 'receive', type: 'tmm.receive' },
  ], edges: ['at', 'dynamic', 'card'].map((from, i) => ({ id: 'e' + i, from, to: ['dynamic', 'card', 'receive'][i] })) }
  const checked = await h.url('/api/workflows/preview', { method: 'POST', body: { id: 'apps', graph } })
  const { issues } = (await checked.json()).check
  assert.deepEqual(issues.filter((i: any) => i.kind === 'input').map((i: any) => [i.nodeId, i.field]), [['at', 'members']])
  assert.equal(issues.filter((i: any) => i.kind === 'local' && /未绑定/.test(i.message)).length, 4)
  for (const enabled of [false, true]) {
    const res = await h.url('/api/plugins/enabled', { method: 'POST', body: { name, enabled } })
    assert.equal((await res.json()).hotReloaded, true)
    assert.equal(!!(await app()), enabled)
    for (const node of nodes) assert.equal(!!h.host.ctx.nodes.entry(node), enabled)
  }
})

test('the packaged Apple Silicon SDK loads from a standalone copy', {
  skip: process.platform !== 'darwin' || process.arch !== 'arm64',
}, async () => {
  const dir = makeTempDir('tmm-native-')
  cpSync(source, dir, { recursive: true })
  const { load } = await import(pathToFileURL(join(dir, 'src/binding.ts')).href)
  const [first, second] = await Promise.all([load(), load()])
  assert.equal(typeof first.create, 'function')
  assert.equal(first, second)
})
