import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES } from '../../flowx/packages/plugin-manager/src/transfer.ts'
import { checkReservation, delisting } from '../../flowx/packages/marketplace/src/delisting.ts'
import { parseIndex } from '../../flowx/packages/marketplace/src/catalog.ts'
import { inspectFiles, publication, publicationFiles, syntaxCheck } from '../../flowx/packages/marketplace/src/publication.ts'

import { catalogAt } from './build-index.mjs'

type PullSource = { owner: number; sender: number }

// Run only code from the base checkout. Read proposed files as Git blobs, never as a workspace.
export async function checkSubmission(cwd: string, base: string, head: string, author: number, login: string, source?: PullSource) {
  if (![base, head].every(value => /^[a-f0-9]{40}$/.test(value)) || !Number.isSafeInteger(author) || author <= 0 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/.test(login)) {
    throw new Error('Missing pull request identity or revision')
  }
  const git = (...args: string[]) => execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd, maxBuffer: 17 * 1024 * 1024,
  })
  function text(data: Buffer) {
    if (!isUtf8(data)) throw new Error('文件名和市场索引必须使用 UTF-8')
    return data.toString()
  }
  const changed = text(git('diff', '--no-renames', '--ignore-submodules=none', '--name-only', '-z', base, head)).split('\0').filter(Boolean)
  if (source && (source.owner !== author || source.sender !== author)) {
    throw new Error('投稿分支所有者、推送人和 PR 作者必须为同一 GitHub 账号')
  }
  if (changed.includes('index.jsonl')) throw new Error('index.jsonl 只能由 GitHub Actions 生成')
  const listingPaths = changed.filter(path => path.startsWith('listings/'))
  if (listingPaths.length !== 1) throw new Error('每个 PR 只能改一个独立索引文件')
  const indexPath = listingPaths[0]
  const items = (ref: string) => [...catalogAt(cwd, ref).values()].map(item => JSON.stringify(item) + '\n').join('')
  const before = items(base)
  const after = items(head)
  const old = parseIndex(before)
  function tree(ref: string, dir: string) {
    return text(git('ls-tree', '-rzl', ref, '--', dir || '.')).split('\0').filter(Boolean).map(line => {
      const match = /^(\d{6}) (?:blob|commit) ([a-f0-9]{40}) +(\d+|-)\t(.+)$/s.exec(line)
      if (!match || !match[4].startsWith(dir)) throw new Error('无效的市场文件')
      return { mode: match[1], sha: match[2], size: Number(match[3]), path: match[4] }
    })
  }
  const read = (sha: string) => git('cat-file', 'blob', sha)
  const current = parseIndex(after)
  const removed = old.filter(item => !current.some(p => p.name === item.name))
  const baseFiles = tree(base, '')
  if (removed.length) {
    if (removed.length !== 1) throw new Error('每次只能下架一个插件')
    const { name, version } = removed[0]
    const path = '.delisted/' + name + '.json'
    if (!version || !changed.includes(path) || changed.some(f => f !== path && f !== indexPath && !f.startsWith(name + '/')) ||
        git('ls-tree', head, '--', name).length) throw new Error('必须完整删除目标目录，只能同时修改索引和下架记录')
    const [archive] = tree(head, path)
    if (archive?.path !== path || archive.mode !== '100644' || archive.size > 8192) throw new Error('下架记录无效')
    const content = text(read(archive.sha))
    const { category, reason } = JSON.parse(content)
    // Recursive ls-tree omits directories. Bind the request to the exact original tree too.
    const folder = git('ls-tree', base, '--', name).toString().match(/^040000 tree ([a-f0-9]{40})\t/)
    if (!folder) throw new Error('原插件目录无效')
    baseFiles.push({ path: name, sha: folder[1], mode: '040000', size: 0 })
    const plan = await delisting(before, author, { name, version, category, reason }, baseFiles, async sha => read(sha))
    if (plan.index !== after) throw new Error('只能移除对应的一行索引')
    if (content !== plan.archive.content) throw new Error('下架记录与原作者、版本、目录或说明不一致')
    return
  }

  const updates = current.filter(item => !old.some(p => p.name === item.name && p.version === item.version))
  if (updates.length !== 1) throw new Error('每次投稿须新增或升级一个插件')
  const item = updates[0]
  if (indexPath !== 'listings/' + item.name + '.json') throw new Error('市场条目路径不匹配')
  const prefix = item.name + '/'
  if (changed.some(path => path !== indexPath && !path.startsWith(prefix))) throw new Error('投稿修改了其他目录')
  if (!changed.includes(prefix + 'plugin.json')) throw new Error('投稿必须同时新增或升级 plugin.json')
  const entries = tree(head, prefix)
  let size = 0
  if (entries.length > MAX_UPLOAD_FILES) throw new Error('文件数超过上限')
  const files = entries.map(file => {
    if (!['100644', '100755'].includes(file.mode)) throw new Error('不能包含链接、子模块或特殊文件')
    if ((size += file.size) > MAX_UPLOAD_BYTES) throw new Error('插件大小超过上限')
    return { path: file.path.slice(prefix.length), data: read(file.sha) }
  })
  const snapshot = inspectFiles(files, readdirSync(new URL('../../flowx/plugins/', import.meta.url)), true)
  if (snapshot.name !== item.name) throw new Error('清单名称与市场索引不一致')
  const expected = publication(before, author, snapshot, {
    title: item.title || '', description: item.description, types: item.types || [],
    image: item.image?.slice(item.name.length + 1) || '', notes: '',
  }, login)
  const row = JSON.stringify({ ...expected.entry, owner: login }) + '\n'
  if (text(git('show', head + ':' + indexPath)) !== row || Buffer.byteLength(after) > 1024 * 1024) {
    throw new Error('只能追加新插件条目或更新原投稿人的条目，禁止改动其他字段或维护者')
  }
  if (!expected.previous) await checkReservation(item.name, snapshot.version, author, baseFiles, async sha => read(sha))
  const { changes } = await publicationFiles(snapshot, expected.previous, baseFiles, read)
  for (const [i, change] of changes.entries()) {
    if (change.previousSha && change.mode !== entries[i].mode) throw new Error('禁止修改已有文件权限')
  }
  await syntaxCheck(snapshot)
}

if (import.meta.main) {
  const { BASE_SHA, MERGE_SHA, AUTHOR_ID, AUTHOR_LOGIN, OWNER_ID, SENDER_ID } = process.env
  await checkSubmission(process.cwd(), BASE_SHA || '', MERGE_SHA || '', Number(AUTHOR_ID), AUTHOR_LOGIN || '', {
    owner: Number(OWNER_ID), sender: Number(SENDER_ID),
  })
}
