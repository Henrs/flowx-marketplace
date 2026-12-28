import { readFile, unlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliDecompress } from 'node:zlib'
import type { SDK } from './native.ts'

type Binding = { create(account: string, config: Record<string, unknown>): SDK }
let loading: Promise<Binding> | undefined

async function unpack(): Promise<Binding> {
  const name = `im-ffi-node.${process.platform}-${process.arch}.node`
  const dir = join(import.meta.dirname, '../native')
  const packed = await readFile(join(dir, name + '.br'))
  const bytes = await promisify(brotliDecompress)(packed, { maxOutputLength: 64 * 1024 * 1024 })
  // Each hot revision has a private directory. Keep the temporary file out of plugin exports.
  const file = join(dir, '.' + name)
  await writeFile(file, bytes, { flag: 'wx', mode: 0o700 })
  try {
    const { JsImSdk } = createRequire(import.meta.url)(file)
    if (typeof JsImSdk?.create !== 'function') throw new Error('Missing JsImSdk.create')
    return JsImSdk
  } finally {
    await unlink(file)
  }
}

export function load() {
  return loading ??= unpack().catch(error => { loading = undefined; throw error })
}
