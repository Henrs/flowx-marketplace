import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../flowx/tests/helpers.ts'
import { inspectFiles, publication, readSource } from '../../flowx/packages/marketplace/src/publication.ts'
import { checkSubmission } from '../.github/check-marketplace.ts'
import { buildIndex } from '../.github/build-index.mjs'

const indexPath = 'listings/demo.json'
const manifest = { version: '1.0.0', name: 'demo', entry: './index.mjs' }
const fields = { title: '测试', description: '简介', types: ['页面'], notes: '首次发布', image: '' }

function fixture() {
  const dir = makeTempDir('submission-')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir }).toString().trim()
  git('init', '-q', '-b', 'main')
  const commit = () => {
    git('add', '.')
    git('-c', 'user.name=Flowx', '-c', 'user.email=test@example.com', 'commit', '-qm', 'market')
    return git('rev-parse', 'HEAD')
  }
  mkdirSync(join(dir, 'listings'))
  writeFileSync(join(dir, 'index.jsonl'), '')
  const sha = commit()
  return { dir, sha, commit, git }
}

test('trusted-base CI reads blobs without executing plugins and rejects unauthorized edits', async () => {
  const { dir, sha, commit } = fixture()
  const path = join(dir, 'demo')
  mkdirSync(path)
  writeFileSync(join(path, 'plugin.json'), JSON.stringify(manifest))
  writeFileSync(join(path, 'index.mjs'), 'throw new Error("must not execute")')
  const files = readSource(path)
  assert.throws(() => inspectFiles(files, ['demo']), /系统插件/)
  const snapshot = inspectFiles(files, [])
  const before = publication('', 123, snapshot, fields, 'demo-user').index
  writeFileSync(join(dir, indexPath), before)
  const next = commit()
  await checkSubmission(dir, sha, next, 123, 'demo-user')
  await assert.rejects(checkSubmission(dir, sha, next, 123, 'impersonator'), /维护者/)
  await assert.rejects(checkSubmission(dir, sha, next, 124, 'other-user'), /维护者/)
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '1.1.0' }))
  const revised = inspectFiles(readSource(path), [])
  assert.throws(() => publication(before, 124, revised, fields, 'other-user'), /原投稿人/)
  writeFileSync(join(dir, indexPath), publication(before, 123, revised, fields, 'demo-user').index)
  const update = commit()
  await checkSubmission(dir, next, update, 123, 'demo-user')
  await assert.rejects(checkSubmission(dir, next, update, 123, 'wrong-name'), /维护者/)
  writeFileSync(join(dir, 'unrelated'), 'outside')
  await assert.rejects(checkSubmission(dir, next, commit(), 123, 'demo-user'), /其他目录/)
  symlinkSync(join(path, 'index.mjs'), join(path, 'link'))
  assert.throws(() => readSource(path), /链接/)
  assert.throws(() => inspectFiles([...files, { path: '.env', data: Buffer.from('secret') }], []), /凭据/)
  assert.throws(() => inspectFiles([...files, { path: '../outside', data: Buffer.from('') }], []), /无效/)
  assert.throws(() => inspectFiles([...files, { path: 'token.txt', data: Buffer.from('ghp_' + 'a'.repeat(32)) }], []), /密钥/)
  assert.equal(readFileSync(join(path, 'index.mjs'), 'utf8'), 'throw new Error("must not execute")')
})

test('CI enforces one new directory, one index row and the authenticated PR and branch identities', async () => {
  const { dir, sha, commit } = fixture()
  const root = dir
  const path = join(root, 'demo')
  const index = join(dir, indexPath)
  const origin = { owner: 123, sender: 123 }
  writeFileSync(join(dir, 'README.md'), 'unrelated')
  const outside = commit()
  await assert.rejects(checkSubmission(dir, sha, outside, 123, 'demo-user', origin), /索引文件/)
  const other = JSON.stringify({ name: 'other', dir: 'other', version: '1.0.0', maintainers: [456] }) + '\n'
  writeFileSync(join(dir, 'listings/other.json'), other)
  mkdirSync(join(root, 'other'))
  writeFileSync(join(root, 'other', 'file'), 'unmodified')
  const baseline = commit()
  mkdirSync(path)
  writeFileSync(join(path, 'index.mjs'), 'export function apply() {}')
  const occupied = commit()
  writeFileSync(join(path, 'plugin.json'), JSON.stringify(manifest))
  const first = publication('', 123, inspectFiles(readSource(path), []), fields, 'demo-user')
  writeFileSync(index, first.index)
  const submitted = commit()
  await checkSubmission(dir, baseline, submitted, 123, 'demo-user', origin)
  await assert.rejects(checkSubmission(dir, occupied, submitted, 123, 'demo-user'), /目录已存在/)
  await assert.rejects(checkSubmission(dir, baseline, submitted, 123, 'demo-user', { ...origin, sender: 456 }), /同一 GitHub/)
  await assert.rejects(checkSubmission(dir, baseline, submitted, 123, 'demo-user', { ...origin, owner: 456 }), /同一 GitHub/)
  writeFileSync(join(dir, 'listings/other.json'), other.replace('[456]', '[123]'))
  await assert.rejects(checkSubmission(dir, baseline, commit(), 123, 'demo-user'), /独立索引/)
  writeFileSync(join(dir, 'listings/other.json'), other)
  writeFileSync(join(root, 'other', 'file'), 'tampered')
  await assert.rejects(checkSubmission(dir, baseline, commit(), 123, 'demo-user'), /其他目录/)
  writeFileSync(join(root, 'other', 'file'), 'unmodified')
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '2.0.0' }))
  const updated = publication(first.index, 123, inspectFiles(readSource(path), []), fields, 'demo-user')
  writeFileSync(index, updated.index)
  const upgrade = commit()
  await checkSubmission(dir, submitted, upgrade, 123, 'demo-user', origin)
  await assert.rejects(checkSubmission(dir, submitted, upgrade, 456, 'other-user'), /原投稿人/)
  writeFileSync(index, updated.index.replace('[123]', '[456]'))
  const takeover = commit()
  await assert.rejects(checkSubmission(dir, submitted, takeover, 456, 'other-user'), /原投稿人/)
  await assert.rejects(checkSubmission(dir, submitted, takeover, 123, 'demo-user'), /只能追加/)
  writeFileSync(index, updated.index)
  renameSync(join(path, 'index.mjs'), join(path, 'moved.mjs'))
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '2.0.0', entry: './moved.mjs' }))
  await assert.rejects(checkSubmission(dir, submitted, commit(), 123, 'demo-user'), /不能删除或重命名/)
  writeFileSync(index, first.index)
  const inconsistent = commit()
  await assert.rejects(checkSubmission(dir, inconsistent, upgrade, 123, 'demo-user'), /原清单与索引不一致/)
})

test('delisting removes one complete directory and reserves the name for its original submitter', async () => {
  const { dir, commit } = fixture()
  const index = join(dir, indexPath)
  const target = join(dir, 'demo')
  const origin = { owner: 123, sender: 123 }
  const other = JSON.stringify({ name: 'other', dir: 'other', version: '2', maintainers: [456] }) + '\n'
  const plugin = { name: 'demo', dir: 'demo', version: '1.0.0', maintainers: [123] }
  const create = (version = '1.0.0') => {
    mkdirSync(target)
    writeFileSync(join(target, 'plugin.json'), JSON.stringify({ ...manifest, version }))
    writeFileSync(join(target, 'index.mjs'), 'throw new Error("no execution")')
  }
  create()
  writeFileSync(index, JSON.stringify(plugin) + '\n')
  writeFileSync(join(dir, 'listings/other.json'), other)
  const baseline = commit()
  const tree = execFileSync('git', ['rev-parse', baseline + ':demo'], { cwd: dir }).toString().trim()
  const record = { name: 'demo', version: '1.0.0', author: 123, tree, category: '停止维护',
    reason: '上游停止维护，用户可以迁移到新插件。' }
  mkdirSync(join(dir, '.delisted'))
  const archive = join(dir, '.delisted/demo.json')
  const save = (extra = {}) => writeFileSync(archive, JSON.stringify({ ...record, ...extra }) + '\n')
  save()
  unlinkSync(index)
  const check = (sha: string) => checkSubmission(dir, baseline, sha, 123, 'demo-user', origin)
  await assert.rejects(check(commit()), /完整删除/)
  renameSync(target, join(makeTempDir('removed-'), 'demo'))
  const removed = commit()
  await check(removed)
  await assert.rejects(checkSubmission(dir, baseline, removed, 456, 'other-user', { owner: 456, sender: 456 }), /首次投稿/)
  await assert.rejects(checkSubmission(dir, baseline, removed, 123, 'demo-user', { ...origin, sender: 456 }), /同一 GitHub/)
  for (const extra of [{ reason: '不要了' }, { category: '随便' }, { reason: '理由'.repeat(10) },
    { author: 456 }, { tree: '0'.repeat(40) }, { version: '2.0.0' }, { extra: true }]) {
    save(extra)
    await assert.rejects(check(commit()), /下架/)
  }
  save()
  writeFileSync(join(dir, 'listings/other.json'), other.replace('[456]', '[123]'))
  await assert.rejects(check(commit()), /独立索引/)
  writeFileSync(join(dir, 'listings/other.json'), other)
  writeFileSync(join(dir, 'README.md'), 'new file')
  await assert.rejects(check(commit()), /完整删除/)
  renameSync(join(dir, 'README.md'), join(makeTempDir('removed-'), 'README.md'))
  create('2.0.0')
  const snapshot = inspectFiles(readSource(target), [])
  writeFileSync(index, publication('', 456, snapshot, fields, 'other-user').index)
  await assert.rejects(checkSubmission(dir, removed, commit(), 456, 'other-user'), /原投稿人/)
  writeFileSync(index, publication('', 123, snapshot, fields, 'demo-user').index)
  await checkSubmission(dir, removed, commit(), 123, 'demo-user', origin)
})

test('independent submissions merge in either order and only Actions writes the aggregate', async () => {
  const { dir, sha, commit, git } = fixture()
  const branches: string[] = []
  for (const name of ['demo', 'second']) {
    git('checkout', '-q', '-b', name, sha)
    const path = join(dir, name)
    mkdirSync(path)
    mkdirSync(join(dir, 'listings'), { recursive: true })
    writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, name }))
    writeFileSync(join(path, 'index.mjs'), 'throw new Error("do not run")')
    const row = publication('', 123, inspectFiles(readSource(path), []), fields, 'demo-user').index
    writeFileSync(join(dir, 'listings', name + '.json'), row)
    const branch = commit()
    branches.push(branch)
    await checkSubmission(dir, sha, branch, 123, 'demo-user')
    writeFileSync(join(dir, 'index.jsonl'), row)
    await assert.rejects(checkSubmission(dir, sha, commit(), 123, 'demo-user'), /GitHub Actions/)
  }
  for (const [base, other] of [branches, [...branches].reverse()]) {
    const tree = git('merge-tree', '--write-tree', base, other)
    await checkSubmission(dir, base, tree, 123, 'demo-user')
    const rows = buildIndex(dir, tree).trim().split('\n').map(line => JSON.parse(line).name)
    assert.deepEqual(rows, ['demo', 'second'])
    // The publishing job can land between two independent PRs sharing the same original base.
    git('checkout', '-q', '--detach', base)
    const generated = buildIndex(dir, base)
    writeFileSync(join(dir, 'index.jsonl'), generated)
    const published = commit()
    const merged = git('merge-tree', '--write-tree', published, other)
    await checkSubmission(dir, published, merged, 123, 'demo-user')
    assert.equal(git('show', merged + ':index.jsonl'), generated.trim())
    assert.equal(buildIndex(dir, merged), generated + buildIndex(dir, other))
  }
})

test('CI admits 32 MiB, validates foreign builds without loading them and rejects a mismatched platform list', async () => {
  const { dir, sha, commit } = fixture()
  const path = join(dir, 'demo')
  mkdirSync(path)
  const platforms = [process.platform === 'darwin' ? 'windows-x64' : 'macos-arm64']
  const plugin = JSON.stringify({ ...manifest, platforms })
  const script = 'throw new Error("must not execute")'
  writeFileSync(join(path, 'plugin.json'), plugin)
  writeFileSync(join(path, 'index.mjs'), script)
  const bytes = 32 * 1024 * 1024 - Buffer.byteLength(plugin) - Buffer.byteLength(script)
  writeFileSync(join(path, 'asset.bin'), Buffer.alloc(bytes))
  const source = inspectFiles(readSource(path), [])
  const { index } = publication('', 123, source, fields, 'demo-user')
  assert.deepEqual(JSON.parse(index).platforms, platforms)
  writeFileSync(join(dir, indexPath), index)
  const accepted = commit()
  await checkSubmission(dir, sha, accepted, 123, 'demo-user')
  assert.equal(buildIndex(dir, accepted), index)
  writeFileSync(join(path, 'extra'), 'x')
  await assert.rejects(checkSubmission(dir, sha, commit(), 123, 'demo-user'), /大小超过上限/)
  unlinkSync(join(path, 'extra'))
  writeFileSync(join(dir, indexPath), JSON.stringify({ ...JSON.parse(index), platforms: ['linux'] }) + '\n')
  const mismatch = commit()
  await assert.rejects(checkSubmission(dir, sha, mismatch, 123, 'demo-user'), /条目|维护者|平台/)
  assert.throws(() => buildIndex(dir, mismatch), /platforms/)
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, platforms: [] }))
  assert.throws(() => buildIndex(dir, commit()), /platforms 无效/)
})
