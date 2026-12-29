// pnpm test:browser runs a disposable, offline Chromium profile on the local UI fixture.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { makeTempDir } from '../../flowx/tests/helpers.ts'

const dir = makeTempDir('feishu-ui-')
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const styles = read('../../flowx/plugins/flowx-apps/client.js').split('const CSS = `')[1].split('`')[0]
const fixture = join(dir, 'page.html')
writeFileSync(
  fixture,
  `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>${styles}
.fx-apps{width:420px; overflow:auto; height:290px;container-type:inline-size}
.fx-scroll{overflow:auto; scrollbar-gutter:stable}
body{font:14px system-ui} button{padding:6px}
</style>
<div class="fx-apps"></div><div id="custom" style="height:500px"></div><div id="result">waiting</div>
<script type="module">
${read('../client.js')}
${read('../examples/page.js')}
const result = document.querySelector('#result')
const frame = () => new Promise(resolve => { requestAnimationFrame(resolve); setTimeout(resolve,40) })
const check = (ok,name) => { if (!ok) throw Error(name) }
const ctx = new Map()
ctx.provide = (k,v) => ctx.set(k,v)
const el = (tag,style='',text='') => {
  const node = document.createElement(tag)
  node.className = style
  node.textContent = text
  return node
}
const button = (text,style,fn) => {
  const item = el('button',style,text)
  item.onclick = fn
  return item
}
let resolveStatus
const post = () => new Promise(resolve => {resolveStatus = resolve})
try {
  apply(ctx)
  const apps = document.querySelector('.fx-apps')
  const panel = ctx.get('apps.view.feishu-desktop')({app:{},el,icon:() => el('i','fx-apps-icon'),button,post})
  apps.append(panel.node)
  const group = apps.querySelector('.fx-apps-group')
  apps.scrollTop = 40
  const y = group.getBoundingClientRect().top
  function stable() {
    check(group.getBoundingClientRect().top === y && apps.scrollTop === 40,'layout shifted')
  }
  const status = {ok:true,result:{running:true,accessibility:false}}
  resolveStatus(status)

  await frame()
  stable()
  const refresh = apps.querySelector('button')
  refresh.click()

  await frame()
  stable()
  resolveStatus({ok:true,result:{running:true,accessibility:true}})

  await frame()
  stable()
  check(apps.innerText.includes('辅助功能已开启'),'status update')
  panel.dispose()
  const sent = []
  const payload = {template:'研发日报',fields:[{label:'风险',value:'<img src=x>'}],context:['汇报给','负责人']}
  ctx.set('feishu',service(async (url,opt) => {
    if (opt.body) sent.push([url,JSON.parse(opt.body)])
    return Response.json(url === '/api/runs' ? {runId:'a'} : {
      run:{status:'waiting',wait:{node:'feishu.reportReview',waitId:'b',payload}}
    })
  }))
  const page = reportPage(ctx,'demo','研发日报',['风险'])
  document.querySelector('#custom').append(page.node)
  page.node.querySelector('textarea').value = '无'
  await page.node.querySelector('button').onclick()
  check(sent[0][1].input.rules[0].value === '无','field input')
  await page.node.querySelectorAll('button')[1].onclick()
  check(!page.node.querySelector('img') && page.node.innerText.includes('<img src=x>'),'text handling')
  check(sent.length === 1,'no action before approval')
  await page.node.querySelectorAll('button')[2].onclick()
  check(sent[1][0] === '/api/waits/b/resume' && sent[1][1].payload === false,'decision')
  page.dispose()
  result.textContent = 'PASS'
} catch (e) { result.textContent = 'FAIL ' + e.message }
</script>`,
)
const html = execFileSync(
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  [
    '--headless',
    '--disable-extensions',
    '--no-first-run',
    '--disable-background-networking',
    '--user-data-dir=' + join(dir, 'profile'),
    '--virtual-time-budget=4000',
    '--dump-dom',
    pathToFileURL(fixture).href,
  ],
  { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] },
)
const result = html.match(/<div id="result">(.*?)<\/div>/)?.[1]
assert.equal(result, 'PASS')
console.log('Apps layout, custom fields, preview and cancel passed in Chrome.')
