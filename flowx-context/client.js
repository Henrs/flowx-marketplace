import { createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { Insights } from './client.modules/page.js'
import { labels } from './client.modules/labels.js'

export const inject = ['slots', 'shell']

export function apply(ctx) {
  ctx.shell.registerPage({ id: 'flowx-context', label: labels.title, icon: '◔', order: 20 }, () => {
    const node = document.createElement('div')
    node.className = 'flowx-context'
    const root = createRoot(node)
    root.render(h(Insights))
    return { node, dispose: () => root.unmount() }
  })
}
