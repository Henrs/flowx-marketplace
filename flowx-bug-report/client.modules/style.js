export const styles = `
.fx-apps:has(.br-page){padding:0}
.fx-apps .fx-settings-inner:has(.br-page){max-width:none;width:100%;height:100%;margin:0;padding:0;display:flex;flex-direction:column}
.fx-apps .fx-settings-inner>.br-page{min-height:0;height:auto}
.br-page .br-library{width:min(420px,92vw)}
.br-library .br-side{height:auto;max-height:65vh}
.br-page .br-head h1{flex:1 0 5em;white-space:nowrap}
.br-page,.br-side{font:inherit;color:var(--fx-ink);font-size:14px;line-height:1.55;overflow:auto;height:100%;min-height:0}
.br-page{flex:1 1 auto;width:100%;min-width:0;background:var(--fx-bg);container-type:inline-size}
:is(.br-page,.br-side) *{box-sizing:border-box;min-width:0;overflow-wrap:anywhere}
.br-page h1,.br-page h2{margin:0;font-weight:650}
.br-page h1{font-size:21px;letter-spacing:-.02em}
.br-page h2{font-size:16px}
.br-row,.br-head,.br-media{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.br-row>h2,.br-row>h1,.br-grow{flex:1}
.br-head{padding:18px 22px;background:var(--fx-panel);border-bottom:1px solid var(--fx-border)}
.br-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:start;gap:18px;padding:0 22px 24px}
.br-stack,.br-card,.br-side,.br-page label{display:grid;gap:12px;align-content:start}
.br-page label{gap:5px;font-weight:550;font-size:13px}
.br-card{background:var(--fx-panel);border:1px solid var(--fx-border);border-radius:15px;padding:18px;gap:16px}
.br-side{padding:12px 9px;gap:9px}
:is(.br-page,.br-side) :is(input,textarea,select,button){font:inherit;font-weight:400;padding:8px 10px;background:var(--fx-input);color:var(--fx-ink);border:1px solid var(--fx-border-strong);border-radius:8px;max-width:100%}
.br-page textarea{resize:vertical;width:100%}
.br-head select{max-width:min(50vw,320px)}
:is(.br-page,.br-side) button{cursor:pointer;background:var(--fx-panel);font-weight:550}
:is(.br-page,.br-side) button:hover,.br-side button[aria-current=true]{border-color:var(--fx-accent);background:var(--fx-panel-2)}
.br-side button{text-align:left;display:grid;gap:4px}
:is(.br-page,.br-side) small,.br-page summary{font-size:12px;color:var(--fx-muted)}
.br-page summary{cursor:pointer}
.br-page .br-primary,.br-page .br-primary:hover{background:var(--fx-accent);color:var(--fx-on-accent,var(--fx-bg));border-color:var(--fx-accent)}
.br-feedback{position:sticky;top:0;z-index:2;min-height:44px;padding:6px 22px;background:var(--fx-bg);max-height:25vh;overflow:auto}
.br-status{flex:1 1 140px;color:var(--fx-muted);font-size:13px}
.br-status[data-error=true]{color:var(--fx-red)}
.br-note{padding:12px;background:var(--fx-panel-2);border-radius:9px;white-space:pre-wrap}
.br-media{align-items:start}
.br-media>div{width:calc(50% - 6px)}
.br-media :is(img,video){width:100%;max-height:220px;object-fit:contain;border-radius:8px;background:var(--fx-panel-2)}
.br-page dialog{width:min(780px,90vw);max-height:86vh;color:var(--fx-ink);background:var(--fx-panel);border:1px solid var(--fx-border);border-radius:15px;padding:20px}
.br-page dialog img{width:100%}
.br-page details>.br-stack{padding-top:12px}
.br-page [hidden]{display:none}
@container (max-width:780px){.br-grid{grid-template-columns:1fr;padding:0 12px 16px}.br-head{padding:12px}.br-feedback{padding:6px 12px}.br-card{padding:14px}} 
@container (max-width:660px){
  .br-page .br-head h1{flex:1 0 100%}
  .br-head{gap:6px}
}
@container (max-width:440px){
  .br-head button{flex:1 0 auto}
  .br-media>div{width:100%}
  .br-page .br-grid{padding-inline:8px}
}
.br-page dialog canvas{display:block;width:100%;touch-action:none;cursor:crosshair}
.br-page dialog>.br-row{position:sticky;top:0;z-index:1;background:var(--fx-panel);padding-block:10px}
.br-compare{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start}
.br-compare.br-overlay{grid-template-columns:1fr}
.br-overlay img{grid-area:1/1}
.br-page button:disabled{opacity:.55;cursor:default}
.br-page .br-media>div{padding:9px;border-radius:10px;background:var(--fx-panel-2)}
.br-page .br-media button{font-size:12px;padding:5px 8px}
.br-page .br-history{border-inline-start:2px solid var(--fx-accent);padding-inline-start:10px}
.br-page dialog::backdrop{background:var(--fx-shadow-deep)}
`
