import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeTempDir } from '../../flowx/tests/helpers.ts'
import { inspectFiles, publication, readSource } from '../../flowx/packages/marketplace/src/publication.ts'
import { checkSubmission } from '../.github/check-marketplace.ts'

const indexPath = 'index.jsonl'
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
  writeFileSync(join(dir, indexPath), '')
  const sha = commit()
  return { dir, sha, commit }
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
  const before = publication('', 123, snapshot, fields).index
  writeFileSync(join(dir, indexPath), before)
  const next = commit()
  await checkSubmission(dir, sha, next, 123)
  await assert.rejects(checkSubmission(dir, sha, next, 124), /维护者/)
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '1.1.0' }))
  const revised = inspectFiles(readSource(path), [])
  assert.throws(() => publication(before, 124, revised, fields), /原投稿人/)
  writeFileSync(join(dir, indexPath), publication(before, 123, revised, fields).index)
  const update = commit()
  await checkSubmission(dir, next, update, 123)
  writeFileSync(join(dir, 'unrelated'), 'outside')
  await assert.rejects(checkSubmission(dir, next, commit(), 123), /其他目录/)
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
  await assert.rejects(checkSubmission(dir, sha, outside, 123, origin), /索引文件/)
  const other = JSON.stringify({ name: 'other', dir: 'other', version: '1.0.0', maintainers: [456] }) + '\n'
  writeFileSync(index, other)
  mkdirSync(join(root, 'other'))
  writeFileSync(join(root, 'other', 'file'), 'unmodified')
  const baseline = commit()
  mkdirSync(path)
  writeFileSync(join(path, 'index.mjs'), 'export function apply() {}')
  const occupied = commit()
  writeFileSync(join(path, 'plugin.json'), JSON.stringify(manifest))
  const first = publication(other, 123, inspectFiles(readSource(path), []), fields)
  writeFileSync(index, first.index)
  const submitted = commit()
  await checkSubmission(dir, baseline, submitted, 123, origin)
  await assert.rejects(checkSubmission(dir, occupied, submitted, 123), /目录已存在/)
  await assert.rejects(checkSubmission(dir, baseline, submitted, 123, { ...origin, sender: 456 }), /同一 GitHub/)
  await assert.rejects(checkSubmission(dir, baseline, submitted, 123, { ...origin, owner: 456 }), /同一 GitHub/)
  writeFileSync(index, first.index.replace('[456]', '[123]'))
  await assert.rejects(checkSubmission(dir, baseline, commit(), 123), /只能追加/)
  writeFileSync(index, first.index)
  writeFileSync(join(root, 'other', 'file'), 'tampered')
  await assert.rejects(checkSubmission(dir, baseline, commit(), 123), /其他目录/)
  writeFileSync(join(root, 'other', 'file'), 'unmodified')
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '2.0.0' }))
  const updated = publication(first.index, 123, inspectFiles(readSource(path), []), fields)
  writeFileSync(index, updated.index)
  const upgrade = commit()
  await checkSubmission(dir, submitted, upgrade, 123, origin)
  await assert.rejects(checkSubmission(dir, submitted, upgrade, 456), /原投稿人/)
  writeFileSync(index, updated.index.replace('[123]', '[456]'))
  const takeover = commit()
  await assert.rejects(checkSubmission(dir, submitted, takeover, 456), /原投稿人/)
  await assert.rejects(checkSubmission(dir, submitted, takeover, 123), /只能追加/)
  writeFileSync(index, updated.index)
  renameSync(join(path, 'index.mjs'), join(path, 'moved.mjs'))
  writeFileSync(join(path, 'plugin.json'), JSON.stringify({ ...manifest, version: '2.0.0', entry: './moved.mjs' }))
  await assert.rejects(checkSubmission(dir, submitted, commit(), 123), /不能删除或重命名/)
  writeFileSync(index, first.index)
  const inconsistent = commit()
  await assert.rejects(checkSubmission(dir, inconsistent, upgrade, 123), /原清单与索引不一致/)
})
