import { execFileSync } from 'node:child_process'
import { isUtf8 } from 'node:buffer'
import { lstatSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const indexLimit = 1024 * 1024
const packageLimit = 32 * 1024 * 1024
const pluginName = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/
const marketFields = new Set(['title', 'image', 'types', 'banner', 'maintainers', 'owner'])

function label(value, max) {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value === value.trim() && !value.includes('\0')
}

function listing(name, raw, files) {
  if (!pluginName.test(name) || name.endsWith('.') || ['listings', 'index.jsonl'].includes(name.toLowerCase()) ||
      raw?.name !== name || !label(raw.version, 100) || !label(raw.description, 500)) {
    throw new Error('请核对插件目录、名称、版本和简介 ' + name)
  }
  const { version, description, platforms, marketplace } = raw
  if (platforms !== undefined && (!Array.isArray(platforms) || !platforms.length || new Set(platforms).size !== platforms.length ||
      platforms.some(t => typeof t !== 'string' || !/^(?:macos|windows|linux)(?:-(?:arm64|x64))?$/.test(t)))) {
    throw new Error('插件清单的 platforms 无效 ' + name)
  }
  const { title, types, image, banner, maintainers, owner } = marketplace ?? {}
  if (!label(title, 80) || Object.keys(marketplace).some(key => !marketFields.has(key)) ||
      (banner !== undefined && !label(banner, indexLimit)) ||
      (types !== undefined && (!Array.isArray(types) || types.length > 12 || new Set(types).size !== types.length ||
        types.some(type => !label(type, 32))))) throw new Error('请核对 plugin.json 的 marketplace 展示信息 ' + name)
  if (!Array.isArray(maintainers) || maintainers.length !== 1 || !Number.isSafeInteger(maintainers[0]) || maintainers[0] <= 0 ||
      typeof owner !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/.test(owner)) throw new Error('请核对投稿人 ' + name)
  if (image !== undefined) {
    const icon = files.get(image)
    if (!label(image, 400) || !/\.(png|jpe?g|gif|webp|svg)$/i.test(image) || /[\x00-\x1f\\:]/.test(image) ||
        !icon || icon.size > 256 * 1024) throw new Error('插件图标无效 ' + name)
  }
  return { name, title, version, description, dir: name, ...(image && { image: name + '/' + image }),
    ...(types?.length && { types }), ...(platforms && { platforms }), ...(banner && { banner }), maintainers, owner }
}

function git(cwd, ...args) {
  return execFileSync('git', ['--literal-pathspecs', ...args], { cwd, maxBuffer: packageLimit + indexLimit })
}

// Read the Git tree, never the checkout, plugin code or generated listings. The
// base of a PR may already include merges that the publisher hasn't seen yet.
export function catalogAt(cwd, ref) {
  const dirs = new Map()
  for (const line of git(cwd, 'ls-tree', '-rzl', ref).toString().split('\0')) {
    if (!line) continue
    const [, mode, sha, size, path] = /^(\d{6}) (?:blob|commit) ([a-f0-9]{40}) +(\d+|-)\t(.+)$/s.exec(line)
    const slash = path.indexOf('/')
    const name = path.slice(0, slash)
    if (slash < 0 || name.startsWith('.') || name === 'listings') continue
    if (!dirs.has(name)) dirs.set(name, new Map())
    dirs.get(name).set(path.slice(slash + 1), { mode, sha, size: Number(size) })
  }
  const entries = new Map()
  const names = new Set()
  let total = 0
  for (const [name, files] of dirs) {
    const manifest = files.get('plugin.json')
    if (!manifest) continue
    if (names.has(name.toLowerCase())) throw new Error('插件名称大小写冲突 ' + name)
    names.add(name.toLowerCase())
    if (files.size > 4000) throw new Error('插件文件数超过上限 ' + name)
    let size = 0
    for (const file of files.values()) {
      if (!['100644', '100755'].includes(file.mode)) throw new Error('不能包含链接、子模块或特殊文件 ' + name)
      if ((size += file.size) > packageLimit) throw new Error('插件大小超过上限 ' + name)
    }
    const bytes = git(cwd, 'cat-file', 'blob', manifest.sha)
    if (!isUtf8(bytes)) throw new Error('插件清单须使用 UTF-8 ' + name)
    const entry = listing(name, JSON.parse(bytes.toString()), files)
    total += Buffer.byteLength(JSON.stringify(entry)) + 1
    if (total > indexLimit) throw new Error('市场索引超过 1 MiB')
    entries.set(name, entry)
  }
  return entries
}

export function buildIndex(cwd, ref) {
  const entries = catalogAt(cwd, ref)
  // Keep display order only. All field values come from the manifests.
  const previous = git(cwd, 'show', ref + ':index.jsonl').toString()
  const order = new Set([...previous.split('\n').filter(s => s.trim()).map(s => JSON.parse(s).name), ...entries.keys()])
  return [...order].filter(name => entries.has(name)).map(name => JSON.stringify(entries.get(name)) + '\n').join('')
}

export function publishIndex(cwd) {
  const index = buildIndex(cwd, 'HEAD')
  const dir = join(cwd, 'listings')
  const path = join(cwd, 'index.jsonl')
  mkdirSync(dir, { recursive: true })
  if (!lstatSync(dir).isDirectory() || !lstatSync(path).isFile()) throw new Error('市场索引路径无效')
  const stale = new Set()
  for (const file of readdirSync(dir, { withFileTypes: true })) {
    if (!file.isFile() || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.json$/.test(file.name)) throw new Error('市场条目路径无效')
    stale.add(file.name)
  }
  for (const row of index.split('\n')) {
    if (!row) continue
    const file = JSON.parse(row).name + '.json'
    writeFileSync(join(dir, file), row + '\n')
    stale.delete(file)
  }
  for (const file of stale) unlinkSync(join(dir, file))
  writeFileSync(path, index)
}

if (import.meta.main) publishIndex(process.cwd())
