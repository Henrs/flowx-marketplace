import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { isUtf8 } from 'node:buffer'

// Neither the PR validator nor the publisher loads code from plugin directories.
export function catalogAt(cwd, ref) {
  const git = (...args) => execFileSync('git', ['--literal-pathspecs', ...args], { cwd, maxBuffer: 1024 * 1024 })
  const paths = git('ls-tree', '-rzl', ref, '--', 'listings/').toString().split('\0').filter(Boolean)
  const entries = new Map()
  const names = new Set()
  let size = 0
  for (const line of paths) {
    const match = /^100644 blob ([a-f0-9]{40}) +(\d+)\tlistings\/([a-zA-Z0-9][a-zA-Z0-9._-]*)\.json$/.exec(line)
    if (!match || (size += Number(match[2])) > 1024 * 1024) throw new Error('市场条目须为普通 JSON 文件，合计不超过 1 MiB')
    const bytes = git('cat-file', 'blob', match[1])
    if (!isUtf8(bytes)) throw new Error('市场条目须使用 UTF-8')
    const item = JSON.parse(bytes.toString())
    if (item?.name !== match[3] || item.dir !== item.name || names.has(item.name.toLowerCase())) {
      throw new Error('插件名称、条目路径和目录须一致且唯一')
    }
    names.add(item.name.toLowerCase())
    entries.set(item.name, item)
  }
  return entries
}

export function buildIndex(cwd, ref) {
  const listings = catalogAt(cwd, ref)
  // Keep existing display order, append new plugins in Git path order.
  const previous = execFileSync('git', ['show', ref + ':index.jsonl'], { cwd, encoding: 'utf8' })
  const order = new Set([...previous.split('\n').filter(s => s.trim()).map(s => JSON.parse(s).name), ...listings.keys()])
  const rows = []
  for (const name of order) {
    const entry = listings.get(name)
    if (!entry) continue
    const manifest = JSON.parse(execFileSync('git', ['show', ref + ':' + name + '/plugin.json'], { cwd, encoding: 'utf8' }))
    const targets = manifest.platforms
    if (targets !== undefined && (!Array.isArray(targets) || !targets.length || new Set(targets).size !== targets.length ||
        targets.some(value => typeof value !== 'string' || !/^(?:macos|windows|linux)(?:-(?:arm64|x64))?$/.test(value)))) {
      throw new Error('插件清单的 platforms 无效 ' + name)
    }
    if (JSON.stringify(entry.platforms) !== JSON.stringify(targets)) {
      throw new Error('插件清单与市场条目的 platforms 不一致 ' + name)
    }
    if (manifest.name !== name || !entry.version || manifest.version !== entry.version ||
        entry.maintainers?.length !== 1 || !Number.isSafeInteger(entry.maintainers[0]) || entry.maintainers[0] <= 0 ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/.test(entry.owner || '')) throw new Error('请核对清单和投稿人 ' + name)
    rows.push(JSON.stringify(entry) + '\n')
  }
  const result = rows.join('')
  if (Buffer.byteLength(result) > 1024 * 1024) throw new Error('市场索引超过 1 MiB')
  return result
}

if (import.meta.main) writeFileSync('index.jsonl', buildIndex(process.cwd(), 'HEAD'))
