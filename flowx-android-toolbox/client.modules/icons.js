import { h } from './model.js'

const strokes = {
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  record: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  stop: 'M6 6h12v12H6z',
  refresh: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6',
  manage: 'M3 7h6m4 0h8M3 17h10m4 0h4M9 4v6h4V4zM13 14v6h4v-6z',
  power: 'M12 2v10M6 5.5a9 9 0 1 0 12 0',
  down: 'M3 9h4l5-4v14l-5-4H3zM16 12h6',
  up: 'M3 9h4l5-4v14l-5-4H3zM16 12h6m-3-3v6',
  back: 'M17 4 4 12l13 8z', home: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  recent: 'M5 5h14v14H5z', rotate: 'M3 9a9 9 0 0 1 16-3l2 3m0-5v5h-5M21 15a9 9 0 0 1-16 3l-2-3m0 5v-5h5',
  expand: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
  shrink: 'M9 4v5H4m16 0h-5V4M4 15h5v5m6 0v-5h5',
  close: 'M5 5l14 14M19 5 5 19', phone: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2M11 18h2',
  logs: 'M4 6l6 6-6 6m9 0h7', send: 'M4 4l17 8-17 8 3-8zM7 12h14'
}

export function glyph(name, size = 16) {
  return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: strokes[name] }))
}

export function tool(name, title, onClick, disabled = false) {
  return h('button', { className: 'at-icon', type: 'button', title, 'aria-label': title, disabled, onClick }, glyph(name))
}
