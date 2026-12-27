export const styles = `
.fx-apps.fx-settings:has(.at-application){padding:0;overflow:hidden}
.fx-apps .fx-settings-inner:has(.at-application){height:100%;max-width:none}
.at-application{height:100vh;height:100dvh;width:100%;min-width:0}
.android-tools a{color:var(--fx-accent)}

:is(.android-tools,.at-side){color:var(--fx-ink);font-size:13px;line-height:1.5;box-sizing:border-box}
.android-tools{height:100%;min-height:0;overflow:auto;container-type:inline-size;display:flex;flex-direction:column;gap:10px;padding:14px 18px 10px;background:var(--fx-bg)}
:is(.android-tools,.at-side) *{box-sizing:border-box;min-width:0;overflow-wrap:anywhere}
:is(.android-tools,.at-side) [hidden]{display:none}
:is(.android-tools,.at-side) :is(h1,h2,p){margin:0}
:is(.android-tools,.at-side) :is(h1,h2){font-weight:650;font-size:16px;flex:1 1 auto}
.android-tools h1{font-size:19px;letter-spacing:-.02em}
.at-row{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.at-row>span,.at-row>small{flex:1 1 130px}
:is(.android-tools,.at-side) :is(button,select,input:not([type=checkbox])){max-width:100%;font:inherit;padding:6px 10px;color:inherit;background:var(--fx-input);border:1px solid var(--fx-border-strong);border-radius:8px}
.android-tools input:not([type=checkbox]){flex:1 1 130px}
.android-tools select{max-width:min(100%,340px)}
:is(.android-tools,.at-side) button{cursor:pointer;font-weight:550;background:var(--fx-panel)}
.android-tools button.at-primary{background:var(--fx-accent);color:var(--fx-on-accent,var(--fx-bg));border-color:var(--fx-accent)}
:is(.android-tools,.at-side) button:enabled:hover{border-color:var(--fx-accent)}
:is(.android-tools,.at-side) button[aria-pressed=true]{border-color:var(--fx-accent);color:var(--fx-accent);background:var(--fx-tint)}
:is(.android-tools,.at-side) :disabled{opacity:.58;cursor:default}
:is(.android-tools,.at-side) small,.at-status,.at-preview{color:var(--fx-muted);font-size:12px}
.android-tools .at-danger{color:var(--fx-red)}
.at-side,.at-side>button,.at-stack,.android-tools article,.at-confirm,.at-view{display:grid;gap:12px;align-content:start}
.at-side{padding:12px 9px;grid-template-columns:minmax(0,1fr)}
.at-side>button,.at-history button{text-align:left;display:grid;gap:3px}
.at-side summary{cursor:pointer}
.at-side details{font-size:12px;color:var(--fx-muted)}
.at-status{max-height:70px;flex:none;overflow:auto;display:grid;align-items:center}
.at-status button{margin-inline-start:10px}
.at-tabs{border-bottom:1px solid var(--fx-border);padding-bottom:12px}
.android-tools>.at-row,.android-tools>header,.android-tools>article{flex:none}
.at-work{flex:1 0 auto;min-height:0}
.android-tools article,.at-original{border:1px solid var(--fx-border);background:var(--fx-panel);border-radius:14px;padding:16px;color:var(--fx-ink)}
.at-confirm,.at-drop,.at-metrics>div{background:var(--fx-panel-2);border-radius:10px;padding:14px}
.at-drop{border:1px dashed var(--fx-border-strong);text-align:center;color:var(--fx-muted)}
.at-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px}
.at-metrics strong{display:block;font-size:16px}
.at-tasks{position:sticky;bottom:0;z-index:1;max-height:135px;overflow:auto;flex:none;min-height:52px;padding:8px 12px;border:1px solid var(--fx-border);border-radius:12px;background:var(--fx-panel);display:grid;gap:6px;align-items:center}
.at-gallery{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(245px,1fr);gap:16px}
.at-history,.at-preview,.at-log pre{overflow:auto;overscroll-behavior:contain;min-height:0}
.at-history,.at-preview{height:clamp(260px,48vh,700px)}
.at-history>.at-row{margin-bottom:7px}
.at-history button{flex:1}
.at-preview{display:grid;grid-template-rows:minmax(0,1fr);place-items:center;border-radius:10px;background:var(--fx-panel-2)}
.at-preview :is(img,video){width:100%;height:100%;min-height:0;object-fit:contain}
.at-original{max-width:95vw;max-height:90vh;overflow:auto}
.at-original button{position:sticky;top:0;left:0}
.at-original img{display:block;max-width:none}
.at-log pre{background:var(--fx-panel-2);border-radius:10px;margin:0;white-space:pre-wrap;font:12px/1.6 ui-monospace,monospace;height:clamp(240px,49vh,920px);padding:12px;user-select:text}
@container(max-width:680px){.at-gallery{grid-template-columns:1fr}.at-history{height:230px}.android-tools header select{max-width:100%}}
.android-tools header{gap:6px}
.android-tools header select{width:min(32%,285px)}
.android-tools header .at-online{flex:none;margin-right:8px}
.at-online{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;font-variant-numeric:tabular-nums}
.at-online:before{content:"";width:6px;height:6px;border-radius:50%;background:var(--fx-muted)}
.at-online[data-online=true]:before{background:var(--fx-green)}
.android-tools .at-tabs{gap:clamp(12px,2.7cqw,32px);flex-wrap:nowrap;overflow-x:auto;padding:0;scrollbar-width:thin}
.android-tools .at-tabs button{flex:none;border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:var(--fx-muted);padding:7px 1px 10px}
.android-tools .at-tabs button[aria-pressed=true]{background:none;border-bottom-color:var(--fx-accent);color:var(--fx-ink)}
.android-tools .at-tabs button:hover{color:var(--fx-ink)}
.android-tools button.at-icon{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:7px;color:var(--fx-muted);background:transparent;border:0;border-radius:6px}
.android-tools button.at-icon:enabled:hover{color:var(--fx-ink);background:var(--fx-tint)}
.at-application{position:relative}
.at-live{display:flex;flex-direction:column;flex:1;min-height:0}
.android-tools:has(.at-screen){position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto minmax(0,1fr) auto;gap:0;padding:0;overflow:hidden}
.android-tools:has(.at-screen)>header{grid-area:1/2;padding:4px 8px;flex-wrap:nowrap}
.android-tools:has(.at-screen)>header :is(h1,small){display:none}
.android-tools:has(.at-screen)>header select{width:min(26cqw,260px);order:0}
.android-tools:has(.at-screen)>.at-tabs{grid-area:1/1;padding:0 12px;border:0;align-self:stretch;gap:2cqw}
.android-tools:has(.at-screen)>.at-status{grid-area:2/1/3/-1;padding:0 12px}
.android-tools:has(.at-screen)>.at-live{grid-area:3/1/4/-1}
.android-tools:has(.at-screen)>.at-tasks{grid-area:4/1/5/-1}
.at-mirrors{display:flex;flex-direction:column;flex:1;min-height:0}
.at-screens{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(min(100%,310px),1fr);grid-template-rows:minmax(0,1fr);flex:1;min-height:0;overflow:auto}
.android-tools .at-screen{display:flex;flex-direction:column;position:relative;min-height:0;gap:0;padding:0;border-radius:0;overflow:hidden}
.at-caption,.at-strip,.at-keys{display:flex;align-items:center;gap:2px}
.at-caption{padding:3px 8px;border-bottom:1px solid var(--fx-border);flex:none}
.at-caption strong{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:20%;margin-right:6px}
.at-caption button{flex:none}
.at-caption button:not(.at-icon){padding:3px 8px;font-size:12px}
.at-caption .at-controlling{color:var(--fx-green)}
.at-caption .at-strip{flex:1;overflow-x:auto;scrollbar-width:thin;padding-inline:6px}
.at-keys{border-right:1px solid var(--fx-border);padding-right:6px;margin-right:4px}
.at-caption button.at-icon{color:var(--fx-ink)}
.at-stage{display:grid;place-items:center;overflow:hidden;position:relative;flex:1;min-height:0;background:var(--fx-bg);contain:strict}
.at-stage canvas{display:block;position:absolute;inset:0;margin:auto;user-select:none}
.at-stage canvas[tabindex="0"]{cursor:pointer}
.at-stage small{position:relative;display:grid;place-items:center}
.at-screen .at-rail{position:absolute;right:0;top:38px;bottom:0;width:min(100%,248px);background:var(--fx-panel)}
.android-tools .at-idle{display:grid;grid-template-columns:minmax(0,1fr) 248px;align-content:stretch;gap:0;padding:0}
.at-rail{overflow:auto;border-left:1px solid var(--fx-border)}
.at-rail>div{display:grid;gap:9px;padding:14px}
.at-rail>div+div{border-top:1px solid var(--fx-border)}
.android-tools .at-rail h2{font-size:14px}
.at-rail .at-row{gap:6px}
.at-rail :is(.at-quality,.at-actions) .at-row>*{flex:1}
.at-input{display:flex;gap:5px}
.at-rail .at-actions .at-row{display:grid;grid-template-columns:1fr 1fr}
.at-rail .at-actions select{grid-column:1/-1;grid-row:1}
.android-tools .at-actions button.at-primary{color:var(--fx-ink);border-color:var(--fx-border-strong);background:var(--fx-panel-2)}
.android-tools .at-actions button:enabled:hover{border-color:var(--fx-accent)}
.android-tools .at-idle{flex:1;min-height:295px;overflow:auto}
.at-idle:not(:has(.at-rail)){grid-template-columns:1fr}
.at-welcome{display:grid;gap:14px;place-content:center;justify-items:center;padding:22px;text-align:center}
.at-welcome svg{color:var(--fx-accent)}
.at-welcome p{color:var(--fx-muted)}
.at-welcome button{width:100%;max-width:175px}
.at-live>.at-log{max-height:min(32vh,280px);overflow:auto}
.at-live>.at-log pre{height:160px}
.android-tools .at-screen.at-expanded{position:fixed;inset:0;z-index:50}
@container(max-width:640px){
  .android-tools header select{order:4;width:100%}
  .android-tools .at-idle{display:flex;flex-direction:column}
  .at-idle .at-rail{border-left:0;border-top:1px solid var(--fx-border);flex:none}
}
`
