import { register } from './src/index.ts'

export const inject = ['apps', 'server', 'nodes', 'workflows']

export function apply(ctx) {
  register(ctx, ctx.server.HttpError)
}
