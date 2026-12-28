import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'

const file = 'im-ffi-node.darwin-arm64.node'
const root = resolve(import.meta.dirname, '..')
const output = join(root, 'native')

function build() {
  const sdk = resolve(root, '../../imsdk-v3/rust/crates/im-ffi-node')
  const work = resolve(root, '../.tmp/tmm')
  mkdirSync(work, { recursive: true })
  execFileSync(join(sdk, 'node_modules/.bin/napi'), [
    'build', '--cwd', sdk, '--release', '--platform', '--strip',
    '--target-dir', join(work, 'target'), '--output-dir', work,
  ], { stdio: 'inherit' })
  copyFileSync(join(sdk, 'LICENSE'), join(output, 'LICENSE'))
  return join(work, file)
}

if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('请在 Apple 芯片的 Mac 上构建')
const binary = process.argv[2] ? resolve(process.argv[2]) : build()
if (!process.argv[2]) {
  if (!process.env.APPLE_SIGNING_IDENTITY) throw new Error('请设置桌面版的 APPLE_SIGNING_IDENTITY')
  execFileSync('codesign', ['--force', '--timestamp', '--options', 'runtime', '--sign',
    process.env.APPLE_SIGNING_IDENTITY, binary], { stdio: 'inherit' })
}
execFileSync('codesign', ['--verify', '--strict', binary])
const signature = spawnSync('codesign', ['-dvvv', binary], { encoding: 'utf8' })
if (!/^TeamIdentifier=3VV3V74D8A$/m.test(signature.stderr) || !/^Authority=Developer ID Application:/m.test(signature.stderr)) {
  throw new Error('原生模块必须与 Flowx 桌面版使用同一团队的 Developer ID 签名')
}
if (typeof createRequire(import.meta.url)(binary).JsImSdk?.create !== 'function') throw new Error('Missing JsImSdk.create')
const packed = brotliCompressSync(readFileSync(binary), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } })
writeFileSync(join(output, file + '.br'), packed)
console.log(file, packed.length, 'bytes')
