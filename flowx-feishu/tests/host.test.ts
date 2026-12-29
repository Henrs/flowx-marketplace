import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { Writable } from 'node:stream'
import childProcess from 'node:child_process'
import { makeTempDir } from '../../flowx/tests/helpers.ts'
import { BASE_ENABLED, startExampleHost } from '../../flowx/tests/host-helpers.ts'

const dir = join(import.meta.dirname, '..')
const json = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8'))
const manifest = json('plugin.json')
const example = (name: string) => json('examples/' + name + '.flowx.json')
const weekly = { template: '团队周报', current: '发布', next: '验收', support: '' }

test('real host registers nodes, validates examples and checks the journal before any simulated click', async (t) => {
  const actions: string[] = []
  let pasted = '姓名\t任务\n甲\t验收'
  let changed = false
  let uncertain = false
  let disconnected = false
  // Capture the entire Swift invocation. No client launches, UI writes, or network calls to Feishu.
  t.mock.method(
    childProcess,
    'execFile',
    (cmd: string, args: string[], _opts: unknown, finish: (err: null, out: string) => void) => {
      assert.equal(cmd, '/usr/bin/swift')
      assert.equal(args.length, 1)
      const stdin = new Writable({
        write(chunk, _encoding, done) {
          const data = JSON.parse(chunk.toString())
          const { action } = data
          actions.push(action)
          let result: object
          if (action === 'status') result = { running: true, installed: true, accessibility: true }
          else if (action === 'copyIn') result = { text: pasted }
          else if (action === 'selection') result = { text: '旧文字', title: '测试文档' }
          else if (action === 'docEdit') {
            assert.equal(data.expected, '旧文字')
            result = { state: 'edited' }
          } else if (['reportReview', 'reportFill'].includes(action)) {
            assert.equal(data.source, 'desktop')
            result = { ...data, context: ['汇报给', '负责人'], fingerprint: 'fixture' }
          } else {
            assert.equal(action, 'reportSubmit')
            assert.equal(data.fingerprint, 'fixture')
            assert.equal(disconnected, false)
            if (changed) {
              finish(null, JSON.stringify({ error: '确认后页面已变化' }))
              done()
              return
            }
            if (uncertain) {
              finish(null, JSON.stringify({ error: '请核实', uncertain: true }))
              done()
              return
            }
            result = { state: 'clicked' }
          }
          finish(null, JSON.stringify({ result }))
          done()
        },
      })
      return { stdin }
    },
  )
  const options = {
    dataDir: makeTempDir(),
    enabledPlugins: [...BASE_ENABLED, 'flowx-apps', manifest.name],
    externalPluginDirs: [dir],
  }
  let h = await startExampleHost(options)
  t.after(() => h.host.stop())
  const c = () => h.host.ctx
  const api = async (path: string, body: object = {}) =>
    (
      await h.url('/api/apps/feishu-desktop/' + path, { method: 'POST', headers: { 'x-flowx-apps': '1' }, body })
    ).json()
  const catalog = (await (await h.url('/api/nodes')).json()).nodes
  assert.deepEqual(
    catalog
      .filter((n: any) => n.name.startsWith('feishu.'))
      .map((n: any) => n.name)
      .sort(),
    [...manifest.registrations.nodes].sort(),
  )
  assert.equal((await h.url('/flowx/client/flowx-feishu.js')).status, 200)
  assert.equal(actions.length, 0)
  assert.equal((await api('connect')).ok, true)
  assert.equal((await api('details')).accessibility, true)
  const ids: Record<string, string> = {}
  for (const file of readdirSync(join(dir, 'examples')).filter((x) => x.endsWith('.flowx.json'))) {
    const sample = json('examples/' + file)
    const response = await (await h.url('/api/workflows/preview', { method: 'POST', body: sample })).json()
    assert.deepEqual(response.check?.issues, [], JSON.stringify(response))
    ids[file.split('.')[0]] = c().definitions.importGraph(sample).id
  }
  async function run(id: string, input: object = {}) {
    const { runId } = await c().workflows.start(ids[id], input)
    await c().workflows.waitForIdle()
    return (await c().workflows.get(runId))!
  }
  async function decide(id: string, approved: boolean) {
    const wait = (await c().workflows.get(id))!.wait!
    await c().workflows.resume(wait.waitId, approved)
    await c().workflows.waitForIdle()
    return (await c().workflows.get(id))!
  }
  const table = await run('read-table')
  assert.deepEqual((table.output as any).items, [{ 姓名: '甲', 任务: '验收' }])
  pasted = '事项\t状态\n交付\t完成\n验收\t待办'
  const fromTable = await run('from-table')
  assert.deepEqual(
    (fromTable.output as any)?.fields,
    [
      { label: '本期成果', value: '1. 交付' },
      { label: '下一步', value: '1. 验收' },
    ],
    JSON.stringify(fromTable),
  )
  const draft = await run('weekly', weekly)
  assert.equal(draft.status, 'waiting', JSON.stringify(draft))
  assert.match(JSON.stringify(draft.wait!.payload), /暂无/)
  assert.deepEqual((await decide(draft.runId, false)).output, { state: 'cancelled' })
  const single = example('weekly')
  single.graph.nodes = single.graph.nodes.slice(-1)
  single.graph.edges = []
  ids.forced = c().definitions.importGraph(single).id
  const blocked = await run('forced')
  assert.equal(blocked.status, 'failed')
  assert.match(blocked.error!.message, /紧接/)
  assert.ok(!actions.includes('reportSubmit'))
  const other = await run('custom', {
    template: '产品日报',
    rules: [
      { label: '进展', value: '上线' },
      { label: '风险', value: '没有' },
    ],
  })
  assert.equal(other.status, 'waiting', JSON.stringify(other))
  await h.host.stop()
  h = await startExampleHost(options)
  const submitted = await decide(other.runId, true)
  assert.deepEqual(submitted.output, { state: 'clicked' }, JSON.stringify(submitted))
  assert.equal(actions.filter((x) => x === 'reportSubmit').length, 1)
  changed = true
  const stale = await decide((await run('weekly', weekly)).runId, true)
  assert.equal(stale.status, 'failed')
  assert.match(stale.error!.message, /已变化/)
  changed = false
  uncertain = true
  const lost = await decide((await run('weekly', weekly)).runId, true)
  assert.equal(lost.status, 'interrupted')
  await c().workflows.retry(lost.runId, lost.interruption!)
  await c().workflows.waitForIdle()
  assert.equal((await c().workflows.get(lost.runId))?.status, 'failed')
  assert.equal(actions.filter((x) => x === 'reportSubmit').length, 3)
  uncertain = false
  const document = await run('document', { document: 'https://demo.feishu.cn/docx/Example', text: '新文字' })
  assert.deepEqual((await decide(document.runId, true)).output, { state: 'edited' })
  const last = await run('weekly', weekly)
  await api('disconnect')
  disconnected = true
  assert.equal((await decide(last.runId, true)).status, 'failed')
  assert.equal(actions.filter((x) => x === 'reportSubmit').length, 3)
})
