import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { apply } from '../index.mjs'
import { apply as registerClient } from '../client.js'
import { checkFiles, cleanDraft, similar } from '../report.mjs'

// 小型内存宿主只提供本地服务，模拟重启时共享存储与运行日志。
function fixture() {
  const store = new Map()
  const runs = new Map()
  const nodes = new Map()
  const signal = new AbortController().signal
  const scalar = {trim:() => scalar,min:() => scalar,max:() => scalar,optional:() => scalar}
  let handler
  const events = new Map()
  const connections = []
  const ctx = {
    plugin(plugin) { plugin.apply(ctx) },
    on(name,listener) { events.set(name,listener) },
    nodes:{z:{object:spec => spec,string:() => scalar},register(node) { nodes.set(node.name,node) }},
    server:{route(method,path,fn) { handler = fn }},
    storage:{get:key => structuredClone(store.get(key)),set:(k,v) => store.set(k,structuredClone(v)),
      entries:prefix => structuredClone([...store].filter(([key]) => key.startsWith(prefix)))},
    apps:{
      register(app) { connections.push(app) },
      hasBinding:() => true,
      async checkLocal(app,check) { await check() },
      checkRequest() {},connection() { throw new Error('不应调用平台') },
    },
    definitions:{
      list:() => [{id:'flow',revision:'a'}],triggersEnabled:() => true,get:() => ({artifact:'graph'}),
      load:() => ({triggers:[{id:'entry',type:'testrecord'}],graph:{edges:[{from:'entry'}]}}),
    },
    workflows:{
      getEvents:id => runs.has(id) ? [{}] : [],
      start(id,input,{runId}) {
        assert.equal(runs.has(runId),false)
        runs.set(runId,input)
        throw new Error('lost response')
      },
    },
  }
  const call = (action,body={}) => handler({body,params:{action},signal,response:{setHeader() {}}})
  const create = () => call('save',{id:randomUUID(),revision:0,draft:{title:'返回时闪烁',actual:'短暂白屏'}})
  apply(ctx)
  return {ctx,nodes,call,create,signal,runs,events,connections}
}

test('草稿只接收编辑字段，设计链接必须指向具体节点',() => {
  assert.throws(() => cleanDraft({design:'https://example.invalid/?node-id=1-2'}))
  const d = cleanDraft({design:'https://www.figma.com/design/sample?node-id=1-2',stage:'回归通过',locked:['title','files']})
  assert.equal(d.stage,undefined)
  assert.deepEqual(d.locked,['title'])
  assert.deepEqual(similar('详情返回闪白',[{id:'A',title:'【移动端】详情返回闪白'},{id:'B',title:'登录失败'}]).map(i => i.id),['A'])
})

test('重复证据和超额分组均拒绝',() => {
  assert.throws(() => checkFiles([{blob:'a',size:1},{blob:'a',size:1}]))
  assert.throws(() => checkFiles([1,2,3].map(blob => ({blob,size:12*1024*1024}))))
})

test('本地操作不需要平台授权，旧写入请求不能更改记录',async () => {
  const {call,create} = fixture()
  const r = await create()
  for (const action of ['submit','resolve','workflow']) assert.ok((await call(action,r)).problem)
  assert.deepEqual(await call('open',r),r)
  assert.ok((await call('save',{...r,revision:0})).problem)
  assert.ok((await call('review',{...r,stage:'回归失败',note:''})).problem)
  const updated = await call('review',{...r,stage:'回归失败',note:'仍然闪白'})
  assert.equal(updated.reviews[0].note,'仍然闪白')
  assert.ok((await call('save',r)).problem)
})

test('工作流产生的草稿重放时保留人工修改',async () => {
  const {nodes,call,signal} = fixture()
  const node = nodes.get('testing.draft')
  const exec = {signal,runId:'sample',callIndex:1}
  const data = {title:'用例失败',actual:'未返回'}
  const first = node.execute(data,exec)
  const r = await call('open',{id:first.record})
  await call('save',{...r,draft:{...r.draft,title:'手动修改'}})
  assert.deepEqual(node.execute(data,exec),first)
  assert.equal((await call('open',r)).draft.title,'手动修改')
})

test('工作流启动回执丢失后按原编号恢复，流程不得收到原始笔记和文件',async () => {
  const {ctx,call,create,runs} = fixture()
  const r = await create()
  const workflow = (await call('list')).flows[0].key
  assert.ok((await call('launch',{...r,workflow,confirm:true})).problem)
  apply(ctx)
  const pending = await call('open',r)
  const final = await call('launch',{...pending,workflow,confirm:true})
  assert.equal(final.runs[0].started,true)
  assert.equal(runs.size,1)
  assert.deepEqual(Object.keys([...runs.values()][0]).sort(),['actual','environment','expected','record','stage','steps','title'])
})

test('拆分记录保留原始证据，不允许从页面指定任意媒体地址',async () => {
  const {ctx,call,create} = fixture()
  ctx.blobs = {put() {},get() { throw new Error('不应读取') }}
  const base = await create()
  const saved = await call('add',{...base,mime:'image/png',data:'iVBORw0KGgo='})
  const copy = await call('derive',{...saved,records:[{...saved,keys:[saved.files[0].key]}]})
  assert.equal(copy.files[0].blob,saved.files[0].blob)
  assert.notEqual(copy.files[0].key,saved.files[0].key)
  assert.ok((await call('media',{id:copy.id,file:saved.files[0].key})).problem)
  assert.deepEqual(await call('open',base),saved)
})

test('未确认的回归说明跨页面保留，仅记录状态变化时清空',async () => {
  const {call,create} = fixture()
  const r = await create()
  await call('save',{...r,draft:{...r.draft,nextStage:'回归失败',reviewNote:'复测仍闪白'}})
  const opened = await call('open',r)
  assert.equal(opened.stage,'草稿')
  assert.equal(opened.draft.reviewNote,'复测仍闪白')
  const reviewed = await call('review',{...opened,stage:opened.draft.nextStage,note:opened.draft.reviewNote})
  assert.equal(reviewed.draft.reviewNote,'')
  assert.equal(reviewed.draft.nextStage,'')
  assert.equal(reviewed.reviews[0].note,'复测仍闪白')
})

test('本机应用默认归入开发工具，已主动断开时不自动重连',async () => {
  const {ctx,events,connections} = fixture()
  const [app] = connections
  assert.equal(app.name,'缺陷助手')
  assert.equal(app.category,'开发工具')
  assert.equal(app.view,'bug-report')
  assert.equal(app.icon.protocol,'file:')
  let checks = 0
  ctx.apps.checkLocal = async (connector,check) => {
    assert.equal(connector,app)
    checks++
    await check()
  }
  events.get('flowx/host-ready')()
  assert.equal(checks,1)
  ctx.apps.hasBinding = () => false
  events.get('flowx/host-ready')()
  assert.equal(checks,1)
})

test('Apps 视图常驻，只有明确固定时才注册顶部入口',async () => {
  for (const pinned of [undefined,true,false]) {
    const pages = []
    const views = new Map()
    await registerClient({
      storage:{async get(key) { assert.equal(key,'pinToNavigation'); return pinned }},
      provide(key,render) { views.set(key,render) },
      shell:{registerPage(meta) { pages.push(meta) }},
    })
    assert.equal(typeof views.get('apps.view.bug-report'),'function')
    assert.deepEqual(pages.map(p => p.label),pinned ? ['缺陷助手'] : [])
    if (pinned) assert.ok(pages[0].iconPath)
  }
})

// 所有外部请求都在内存中截获，不读取本机绑定或发出网络请求。
async function submissionFixture(t,app,method = 'token') {
  const fx = fixture()
  const {ctx,call} = fx
  const site = app === 'jira' ? 'https://example.invalid' : ''
  const project = site ? 'DEMO' : '123'
  const grant = {method,label:'示例连接',fields:{url:site},resourceIds:[site],accessToken:'test-only'}
  ctx.apps.connection = async () => grant
  ctx.apps.isCurrent = (name,value) => name === app && value === grant
  ctx.get = () => ({projects:async () => [{site,key:project,name:'示例项目'}],detail:async ({issue}) => ({id:issue,status:'处理中'})})
  ctx.blobs = {put(){},get:() => new Uint8Array([1])}
  const requests = []
  const responses = []
  t.mock.method(globalThis,'fetch',async (url,options) => {
    requests.push({url,...options})
    const response = responses.shift()
    if (!response) throw new Error('模拟断线')
    return response
  })
  const targets = await call('targets',{app})
  const config = {app,project,site,selection:targets.selection,attachments:true}
  const record = await fx.create()
  const ref = {id:record.id,revision:record.revision}
  return {...fx,config,ref,requests,responses,targets,grant}
}

test('扫码连接只读，拒绝伪造 API 连接和提交票据',async t => {
  const {call,ref,config,targets,requests} = await submissionFixture(t,'tapd','qr')
  assert.equal(targets.readOnly,true)
  assert.ok((await call('prepare',{...ref,...config})).problem)
  assert.ok((await call('submit',{...ref,token:'invalid',confirm:true})).problem)
  assert.equal(requests.length,0)
})

test('TAPD 保存偏好、预览、确认后上传，回执防重且支持查状态',async t => {
  const {call,ref,config,requests,responses} = await submissionFixture(t,'tapd')
  config.priority = 'high'
  await call('configure',config)
  const defaults = (await call('list')).submission
  assert.equal(defaults.priority,'high')
  assert.equal(defaults.selection,undefined)
  assert.ok((await call('prepare',{...ref,...config,project:'999'})).problem)
  const record = await call('add',{...ref,mime:'image/png',data:'iVBORw0KGgo='})
  ref.revision = record.revision
  const preview = await call('prepare',{...ref,...config})
  assert.equal(preview.files.length,1)
  assert.equal(JSON.stringify(preview).includes('test-only'),false)
  const approval = {...ref,token:preview.token}
  assert.ok((await call('submit',approval)).problem)
  assert.equal(requests.length,0)
  responses.push(Response.json({status:1,data:{Bug:{id:'123456'}}}),Response.json({status:1}))
  approval.confirm = true
  const saved = await call('submit',approval)
  assert.equal(saved.submission.id,'123456')
  assert.deepEqual(saved.submission.pending,[])
  assert.equal(requests[0].url,'https://api.tapd.cn/bugs')
  assert.equal(requests[0].body.get('priority_label'),'high')
  assert.equal(requests[1].body.get('entry_id'),'123456')
  assert.ok((await call('submit',approval)).problem)
  assert.equal(requests.length,2)
  assert.equal((await call('issueStatus',ref)).status,'处理中')
})

test('Jira 附件失败仍保留工单，已确认的流程只启动一次',async t => {
  const {call,ref,config,requests,responses,runs} = await submissionFixture(t,'jira')
  const record = await call('add',{...ref,mime:'image/png',data:'iVBORw0KGgo='})
  ref.revision = record.revision
  const workflow = (await call('list')).flows[0].key
  const {token} = await call('prepare',{...ref,...config,workflow,module:'示例组件'})
  responses.push(Response.json({key:'DEMO-1'}),new Response('',{status:403}))
  const saved = await call('submit',{...ref,token,confirm:true})
  assert.equal(saved.submission.pending.length,1)
  assert.equal(saved.submission.id,'DEMO-1')
  assert.equal(JSON.parse(requests[0].body).fields.components[0].name,'示例组件')
  assert.equal(requests[1].url,'https://example.invalid/rest/api/2/issue/DEMO-1/attachments')
  assert.equal(runs.size,1)
  assert.equal([...runs.values()][0].issue,'DEMO-1')
  assert.ok((await call('prepare',{...ref,revision:saved.revision,...config})).problem)
})

test('切换账号、修改正文或缺少 Jira 写授权均不能提交',async t => {
  const {call,ctx,ref,config,requests,grant} = await submissionFixture(t,'jira','oauth')
  assert.ok((await call('prepare',{...ref,...config})).problem)
  grant.writableResourceIds = [config.site]
  const {token} = await call('prepare',{...ref,...config})
  assert.ok(token)
  const saved = await call('save',{...ref,draft:{title:'修改',actual:'异常'}})
  ref.revision = saved.revision
  assert.ok((await call('submit',{...ref,token,confirm:true})).problem)
  const next = await call('prepare',{...ref,...config})
  ctx.apps.isCurrent = () => false
  assert.ok((await call('submit',{...ref,token:next.token,confirm:true})).problem)
  assert.equal(requests.length,0)
})

test('明确拒绝可改后重试，断线后禁止重复建单',async t => {
  const {call,ref,config,requests,responses} = await submissionFixture(t,'tapd')
  responses.push(new Response('',{status:400}))
  for (const hint of [/拒绝/,/回执/]) {
    const {token} = await call('prepare',{...ref,...config})
    assert.match((await call('submit',{...ref,token,confirm:true})).problem,hint)
    ref.revision = (await call('open',ref)).revision
  }
  assert.ok((await call('prepare',{...ref,...config})).problem)
  assert.equal(requests.length,2)
})

test('直接返回编号的 TAPD 回执也能关联到本地记录',async t => {
  const {call,ref,config,responses} = await submissionFixture(t,'tapd')
  const {token} = await call('prepare',{...ref,...config})
  responses.push(Response.json({status:'1',data:{id:'456'}}))
  const saved = await call('submit',{...ref,token,confirm:true})
  assert.equal(saved.submission.id,'456')
})

test('Jira Cloud 使用授权站点，回执链接指向站点网页',async t => {
  const {call,ref,config,responses,grant,requests} = await submissionFixture(t,'jira','oauth')
  grant.writableResourceIds = [config.site]
  const {token} = await call('prepare',{...ref,...config})
  responses.push(Response.json({key:'DEMO-2'}),Response.json({baseUrl:'https://example.atlassian.net'}))
  const saved = await call('submit',{...ref,token,confirm:true})
  assert.equal(saved.submission.url,'https://example.atlassian.net/browse/DEMO-2')
  assert.equal(requests.filter(r => r.method === 'POST').length,1)
})
