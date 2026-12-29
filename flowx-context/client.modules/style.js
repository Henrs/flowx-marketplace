export const css = `
.flowx-context { flex:1; width:100%; height:100%; min-width:0; min-height:0; container-type:inline-size; background:var(--fx-bg); color:var(--fx-ink); --ci-pad:clamp(10px,2cqi,28px); --ci-soft:color-mix(in srgb,var(--fx-ink) 5%,var(--fx-card)); --ci-line:1px solid var(--fx-border) }
.flowx-context .ci-root { height:100%; display:flex; flex-direction:column; font-size:13px; line-height:1.45; font-variant-numeric:tabular-nums }
.flowx-context .ci-scroll { min-height:0; flex:1; overflow:auto; scrollbar-gutter:stable; overscroll-behavior:contain }
.flowx-context .ci-scroll[hidden] { display:none }
.flowx-context .ci-wrap,.flowx-context .ci-stack { display:grid; min-width:0; grid-template-columns:minmax(0,1fr); gap:10px; align-content:start }
.flowx-context .ci-wrap { padding:10px var(--ci-pad) 28px; width:100%; max-width:1500px; box-sizing:border-box; margin-inline:auto }
.flowx-context .ci-overview { padding:0 }
.flowx-context .ci-overview[aria-busy=true] { opacity:.65; pointer-events:none }
.flowx-context :is(h1,h2,p) { margin:0; overflow-wrap:anywhere }
.flowx-context h1 { flex:1; font-size:19px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0 }
.flowx-context h2 { display:flex; align-items:center; gap:6px; font-size:13px; font-weight:600; margin-right:auto }
.flowx-context h2 svg { color:var(--fx-muted) }
.flowx-context .ci-line { display:flex; align-items:center; gap:8px; flex-wrap:wrap }
.flowx-context header.ci-line { padding:18px var(--ci-pad) 8px; max-width:1500px; margin-inline:auto; width:100%; box-sizing:border-box }
.flowx-context .ci-filters select { max-width:190px }
.flowx-context :is(button,input,select) { font:inherit; color:inherit; background:var(--ci-soft); border:var(--ci-line); padding:4px 9px; border-radius:5px; min-width:0; max-width:100% }
.flowx-context :is(button,summary,select) { cursor:pointer }
.flowx-context button:disabled { cursor:default; opacity:.55 }
.flowx-context button:hover:not(:disabled) { border-color:var(--fx-blue) }
.flowx-context .ci-seg { display:inline-flex; flex-wrap:wrap; gap:1px; background:var(--ci-soft); border:var(--ci-line); padding:2px; border-radius:6px }
.flowx-context .ci-seg button { border:0; background:none; padding:2px 7px; color:var(--fx-muted); border-radius:4px; font-size:12px }
.flowx-context .ci-seg button:hover { color:var(--fx-ink) }
.flowx-context .ci-seg button[aria-pressed=true] { color:var(--fx-card); background:var(--fx-ink) }
.flowx-context small,.flowx-context p { color:var(--fx-muted); font-size:12px }
.flowx-context p { padding:9px 0 }
.flowx-context :is(.ci-root,.ci-scroll)>p { padding:12px var(--ci-pad) }
.flowx-context .ci-card { background:var(--fx-card); border:var(--ci-line); border-radius:8px; min-width:0; padding:11px 12px; overflow-wrap:anywhere; position:relative }
.flowx-context .ci-heading { margin-bottom:9px; gap:5px }
.flowx-context .ci-charts,.flowx-context .ci-panels,.flowx-context .ci-cards { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
.flowx-context .ci-panels { grid-template-columns:repeat(4,minmax(0,1fr)) }
.flowx-context .ci-cards { grid-template-columns:repeat(3,minmax(0,1fr)); margin-block:9px }
.flowx-context .ci-stats { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px }
.flowx-context .ci-stats>div { border:var(--ci-line); border-radius:6px; background:var(--ci-soft); display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; padding:7px 5px; overflow-wrap:anywhere; text-align:center; font-size:12px }
.flowx-context strong { font-size:20px; font-weight:650 }
.flowx-context .ci-summary .ci-stats { grid-template-columns:repeat(6,minmax(0,1fr)) }
.flowx-context .ci-summary .ci-stats>div { text-align:left; align-items:start; flex-direction:column-reverse; padding:7px 10px; border:0; color:var(--fx-muted) }
.flowx-context .ci-summary strong { color:var(--fx-blue); font-size:18px }
.flowx-context .ci-summary .ci-stats>div:nth-child(3n+1) strong { color:var(--fx-green) }
.flowx-context .ci-summary .ci-stats>div:nth-child(3n) strong { color:var(--fx-purple) }
.flowx-context .ci-heading:has(h2) { border-bottom:var(--ci-line); padding-bottom:7px }
.flowx-context .ci-dot,.flowx-context .ci-legend i { display:inline-block; width:8px; height:8px; border-radius:2px; margin-right:5px; flex:none }
.flowx-context .ci-composition { display:flex; align-items:center; flex-wrap:wrap; gap:14px; padding-bottom:5px }
.flowx-context .ci-ring { width:96px; max-width:100%; display:grid; place-items:center; flex:none }
.flowx-context .ci-ring>* { grid-area:1/1 }
.flowx-context .ci-ring svg { width:100%; display:block }
.flowx-context .ci-ring>span { text-align:center; pointer-events:none; font-size:13px }
.flowx-context .ci-ring small,.flowx-context .ci-legend small { display:block; font-size:11px }
.flowx-context .ci-legend { flex:1 1 180px; display:grid; grid-template-columns:repeat(auto-fit,minmax(min(140px,100%),1fr)); gap:7px 12px }
.flowx-context .ci-legend>div { display:flex; align-items:baseline; font-weight:600; font-size:12px }
.flowx-context .ci-legend small { font-weight:400 }
.flowx-context .ci-legend b { margin-left:auto }
.flowx-context .ci-strip { display:flex; position:absolute; bottom:0; left:0; right:0; height:5px; border-radius:0 0 8px 8px; overflow:hidden }
.flowx-context .ci-plot { display:grid; grid-template-columns:auto minmax(0,1fr); gap:4px 8px }
.flowx-context .ci-plot>div:first-child { display:flex; flex-direction:column; justify-content:space-between; text-align:right }
.flowx-context .ci-plot small { font-size:10px }
.flowx-context .ci-plot>.ci-line { grid-column:2; justify-content:space-between }
.flowx-context .ci-bars,.flowx-context .ci-trend { display:flex; align-items:stretch; overflow-x:auto; background:repeating-linear-gradient(to top,var(--fx-border) 0 1px,transparent 1px 25%) }
.flowx-context .ci-trend { height:98px; margin-block:6px }
.flowx-context .ci-trend button { display:flex; align-items:flex-end; justify-content:center; flex:1 0 5px; border:0; padding:0; border-radius:3px; background:none }
.flowx-context .ci-trend i { flex:1; max-width:12px; min-height:2px; border-radius:2px 2px 0 0 }
.flowx-context .ci-trend [data-known=false] i { opacity:0 }
.flowx-context :is(.ci-trend,.ci-bars) button:is(:hover,[aria-pressed=true]) { background:color-mix(in srgb,var(--fx-blue) 14%,transparent); border-color:var(--fx-blue) }
.flowx-context .ci-bars { gap:2px; margin:12px 0 }
.flowx-context .ci-bars button { flex:1 0 auto; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:4px; min-width:21px; max-width:none; height:160px; padding:3px 1px; border:1px solid transparent; background:none }
.flowx-context .ci-bars small { font-size:10px }
.flowx-context .ci-bars i { width:min(100%,34px); min-height:3px; background:linear-gradient(to top,var(--fx-blue) var(--split),var(--fx-green) var(--split)); border-radius:3px 3px 0 0 }
.flowx-context .ci-bars i[data-status=failed] { background:var(--fx-red) }
.flowx-context .ci-bars i[data-known=false] { background:var(--fx-border) }
.flowx-context .ci-activity,.flowx-context .ci-rank { display:flex; flex-direction:column; min-height:245px }
.flowx-context .ci-heat { display:grid; grid-template-rows:auto repeat(7,19px); grid-auto-columns:max-content; grid-auto-flow:column; align-items:center; gap:3px; margin-block:auto; overflow-x:auto; justify-content:safe center; padding-bottom:6px }
.flowx-context .ci-week { display:grid; grid-row:1/-1; grid-template-rows:auto repeat(7,19px); gap:3px; width:19px }
.flowx-context .ci-week small { white-space:nowrap; font-size:10px; min-height:15px }
.flowx-context .ci-week button,.flowx-context .ci-scale i { background:var(--ci-soft); border:none; padding:0; border-radius:3px }
.flowx-context .ci-activity [data-level="1"] { background:color-mix(in srgb,var(--fx-blue) 25%,var(--fx-card)) }
.flowx-context .ci-activity [data-level="2"] { background:color-mix(in srgb,var(--fx-blue) 50%,var(--fx-card)) }
.flowx-context .ci-activity [data-level="3"] { background:color-mix(in srgb,var(--fx-blue) 75%,var(--fx-card)) }
.flowx-context .ci-activity [data-level="4"] { background:var(--fx-blue) }
.flowx-context .ci-week button:is(:hover,[aria-pressed=true]) { box-shadow:inset 0 0 0 2px var(--fx-ink) }
.flowx-context .ci-scale { font-size:11px; gap:3px; justify-content:flex-end; color:var(--fx-muted) }
.flowx-context .ci-scale i { width:10px; height:10px; border-radius:2px }
.flowx-context .ci-rank-rows { margin-top:9px; height:180px; overflow:auto; overscroll-behavior:contain }
.flowx-context .ci-rank-rows>:is(button,div) { width:100%; display:flex; align-items:center; gap:5px; text-align:left; border:0; border-radius:0; padding:6px 2px; font-size:12px; background:linear-gradient(to right,var(--tone) var(--share),transparent var(--share)) left bottom/100% 1px no-repeat }
.flowx-context .ci-rank-rows button:is(:hover,[aria-pressed=true]) { background-color:var(--ci-soft); color:var(--fx-blue) }
.flowx-context .ci-rank-rows span { white-space:nowrap; text-overflow:ellipsis; overflow:hidden; margin-right:auto }
.flowx-context .ci-rank-rows small { flex:none; font-size:11px }
.flowx-context .ci-rank-rows i { background:var(--tone); width:6px; height:6px; margin:0 }
.flowx-context .ci-sessions h2 { margin-right:0 }
.flowx-context .ci-sessions input { flex:1 1 160px }
.flowx-context .ci-chat { display:flex; flex-direction:column; gap:8px; text-align:left; align-items:stretch; font-size:12px }
.flowx-context .ci-chat>.ci-line { align-items:start }
.flowx-context .ci-chat>.ci-line b { font-size:13px; flex:1 1 120px; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden }
.flowx-context .ci-chat small { font-size:11px }
.flowx-context .ci-chat-stats { display:flex; align-items:center; gap:10px; margin-top:auto }
.flowx-context .ci-chat-stats>span:last-child { flex:1; min-width:0 }
.flowx-context .ci-chat-stats b,.flowx-context .ci-budget b { margin-left:auto }
.flowx-context .ci-mini { width:66px }
.flowx-context .ci-mini>span { font-size:11px }
.flowx-context .ci-mini small { font-size:9px }
.flowx-context .ci-footer { border-top:var(--ci-line); padding-top:6px }
.flowx-context .ci-tag { background:var(--ci-soft); border-radius:4px; padding:2px 7px; font-size:11px; width:fit-content; max-width:100% }
.flowx-context .ci-modes { margin-top:10px }
.flowx-context .ci-values { padding:10px 0; font-size:12px; color:var(--fx-muted) }
.flowx-context .ci-values b { color:var(--fx-ink) }
.flowx-context progress { width:100%; height:10px; margin:10px 0 6px; accent-color:var(--fx-blue) }
.flowx-context small[data-status=failed] { color:var(--fx-red) }
.flowx-context details { margin-top:6px; background:color-mix(in srgb,var(--tone,var(--fx-blue)) 6%,var(--fx-card)); border:var(--ci-line); border-radius:6px; padding:5px 8px }
.flowx-context summary { line-height:1.6 }
.flowx-context pre { padding:10px; font-size:12px; white-space:pre-wrap; overflow-wrap:anywhere; max-height:36vh; overflow:auto; background:var(--fx-bg); border-radius:6px }
@container (max-width:1050px) { .flowx-context .ci-panels { grid-template-columns:repeat(2,minmax(0,1fr)) } .flowx-context .ci-cards { grid-template-columns:repeat(2,minmax(0,1fr)) } .flowx-context .ci-summary .ci-stats { grid-template-columns:repeat(3,minmax(0,1fr)) } }
@container (max-width:900px) { .flowx-context .ci-filters { order:1; flex-basis:100% } }
@container (max-width:740px) { .flowx-context .ci-charts { grid-template-columns:minmax(0,1fr) } .flowx-context .ci-stats { grid-template-columns:repeat(3,minmax(0,1fr)) } }
@container (max-width:570px) { .flowx-context .ci-panels,.flowx-context .ci-cards { grid-template-columns:minmax(0,1fr) } .flowx-context .ci-stats,.flowx-context .ci-summary .ci-stats { grid-template-columns:repeat(2,minmax(0,1fr)) } .flowx-context .ci-filters select { flex:1 1 100px } }
`
