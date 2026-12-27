import { join, dirname, basename } from 'node:path'
import { apply as register, inject } from './src/index.ts'
export { inject }

// 桌面版通过运行时的版本快照装配外部插件。预检进程没有数据目录，也不会发布就绪事件。
export function apply(ctx, config) {
  const location = import.meta.dirname
  const dataDir = basename(location).startsWith('.plugin-revision-')
    ? dirname(location) : join(process.env.FLOWX_APP_DATA_DIR || process.cwd(), 'data')
  register(ctx, { ...config, dataDir }, new URL('./icon.svg', import.meta.url))
}
