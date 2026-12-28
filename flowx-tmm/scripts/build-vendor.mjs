// Run from the Flowx checkout. Only the bundled vendor module ships runtime imports.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(resolve('package.json'))
const { build } = require('esbuild')
const deps = resolve(process.argv[2], 'node_modules')
await build({
  stdin: {
    contents: `export { defineNode, resolveGraphTemplate, z } from '@flowx/sdk'
      export { parseFragment } from 'parse5'
      export { default as qrcode } from 'qrcode-generator'`,
    resolveDir: process.cwd(),
  },
  alias: { parse5: resolve(deps, 'parse5'), 'qrcode-generator': resolve(deps, 'qrcode-generator/dist/qrcode.mjs') },
  platform: 'node', format: 'esm', target: 'node26', bundle: true, minify: true,
  outfile: resolve(import.meta.dirname, '../vendor/deps.mjs'),
})
