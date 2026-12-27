import { submissions } from './submission.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { check, cleanDraft, checkFiles, line, ReportError, similar, stages, templates } from './report.mjs'

export const inject = ['server','nodes']
const extensions = new Map([['image/png','png'],['image/jpeg','jpg'],['image/webp','webp'],['video/mp4','mp4'],['video/quicktime','mov'],['video/webm','webm']])

// MIME 来自浏览器，保存之前还要核对容器签名，防止把任意文档作为媒体保存。
function matchesMedia(bytes,mime) {
  const tag = (start,end) => bytes.toString('latin1',start,end)
  switch (mime) {
    case 'image/png': return bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a'
    case 'image/jpeg': return bytes.subarray(0,3).toString('hex') === 'ffd8ff'
    case 'image/webp': return tag(0,4) === 'RIFF' && tag(8,12) === 'WEBP'
    case 'video/webm': return bytes.subarray(0,4).toString('hex') === '1a45dfa3'
    case 'video/mp4':
    case 'video/quicktime': return ['ftyp','moov','mdat','wide'].includes(tag(4,8))
    default: return false
  }
}

// 仅显示已接线且已开启的触发入口，保存版本以免编辑流程后无意执行新逻辑。
function workflows(ctx) {
  const choices = []
  if (!ctx.definitions || !ctx.workflows) return choices
  for (const record of ctx.definitions.list()) {
    try {
      if (!ctx.definitions.triggersEnabled(record.id)) continue
      const snapshot = ctx.definitions.get(record.id,record.revision)
      if (!snapshot) continue
      const definition = ctx.definitions.load(snapshot)
      if (definition.incompleteReason) continue
      for (const trigger of definition.triggers) {
        if (trigger.type !== 'testrecord' || !definition.graph.edges.some(edge => edge.from === trigger.id)) continue
        choices.push({ key:JSON.stringify([record.id,record.revision,trigger.id]), definition:record.id,
          entry:trigger.id, label:(record.title || record.id) + ' · ' + trigger.id })
      }
    } catch { /* 未加载成功的定义不可启动。 */ }
  }
  return choices
}

function record(id,draft) {
  return {id,draft:cleanDraft(draft),revision:0,files:[],stage:stages[0],reviews:[],runs:[],time:Date.now()}
}

// 未确认的运行只能用原编号和原始快照继续，避免断线重试产生两个任务。
async function launch(ctx,r,input,save) {
  const pending = r.runs.find(run => !run.started)
  const key = line(input.workflow)
  check(input.confirm === true && (!pending || pending.key === key),'请核对要运行的流程')
  const run = pending ?? {key,id:randomUUID(),started:false,time:Date.now()}
  if (!pending || !(await ctx.workflows.getEvents(run.id)).length) {
    const flow = workflows(ctx).find(item => item.key === key)
    check(flow,'流程不可用，请刷新后重新选择')
    if (!pending) {
      check(r.draft.title && r.draft.actual,'请填写标题和实际结果')
      run.label = flow.label
      run.snapshot = {record:r.id,title:r.draft.title,steps:r.draft.steps,actual:r.draft.actual,
        expected:r.draft.expected,environment:r.draft.environment,stage:r.stage}
      if (r.submission?.id) Object.assign(run.snapshot,{issue:r.submission.id,platform:r.submission.app,project:r.submission.project})
      r.runs.push(run)
      save()
    }
    await ctx.workflows.start(flow.definition,run.snapshot,{runId:run.id,
      trigger:{type:'testrecord',definitionId:flow.definition,triggerId:flow.entry}})
  }
  run.started = true
  delete run.snapshot
  save()
}

// 一次工作流调用只生成一份本地记录。重放时保留测试人员编辑后的版本。
export function apply(ctx) {
  // Apps 独立装载或卸载时，工作流节点和本地记录仍由父插件持有。
  ctx.plugin({
    name:'defect-assistant',inject:['apps'],
    apply(scope) {
      const connector = {
        id:'bug-report',name:'缺陷助手',category:'开发工具',view:'bug-report',
        description:'整理缺陷，人工确认后提交到 TAPD 或 Jira，跟踪回归。',
        icon:new URL('./icon.svg',import.meta.url),
        async local() { /* 纯本地工具，无需账号。 */ },
      }
      scope.apps.register(connector)
      // 首次启动让本机工具直接出现在分类侧栏。用户主动断开后交由 Apps 管理。
      scope.on('flowx/host-ready',() => {
        if (scope.apps.hasBinding(connector.id)) {
          void scope.apps.checkLocal(connector,connector.local).catch(() => {
            // 检测失败时仍可从全部应用重新连接。
          })
        }
      })
    },
  })
  const storage = ctx.storage
  const root = 'records/'
  const busy = new Set()
  const delivery = submissions(ctx,workflows,launch,extensions)
  const {z} = ctx.nodes
  ctx.nodes.register({
    name:'trigger.testrecord',title:'缺陷助手 · 手动分析',effect:'pure',
    description:'从缺陷助手页选择一条记录启动。',input:z.object({}),output:z.object({}),
    help:'使用 {{input.title}}、{{input.steps}}、{{input.actual}}、{{input.expected}} 和 {{input.environment}}。',
    execute() { throw new Error('缺陷助手入口不能作为普通步骤执行') },
  })
  ctx.nodes.register({
    name:'testing.draft',title:'缺陷助手 · 创建草稿',effect:'idempotent',
    description:'将测试失败信息留在本机，供人工核对。',
    input:z.object({title:z.string().trim().min(1).max(250),actual:z.string().trim().min(1).max(12000),
      steps:z.string().max(12000).optional(),expected:z.string().max(12000).optional(),environment:z.string().max(512).optional()}),
    output:z.object({record:z.string()}),
    execute(input,exec) {
      exec.signal.throwIfAborted()
      const id = createHash('sha256').update(JSON.stringify([exec.runId,exec.callIndex])).digest('hex')
      if (!storage.get(root + id)) {
        const r = record(id,input)
        r.source = exec.runId
        r.revision = 1
        storage.set(root + id,r)
      }
      return {record:id}
    },
  })

  // 只在用户主动查重时读取项目目录。绑定切换后废弃旧窗口的查询。
  const sessions = new Map()
  async function catalog(action,input,signal) {
    const {app,project,site} = input
    check(['tapd','jira'].includes(app))
    const directory = ctx.get('projects:' + app)
    const grant = await ctx.apps.connection(app)
    const current = () => {
      signal.throwIfAborted()
      check(directory && grant && ctx.apps.isCurrent(app,grant),'请在 Apps 连接平台后重新查询')
    }
    current()
    if (action === 'projects') {
      const items = await directory.projects()
      current()
      const session = randomUUID()
      sessions.set(app,{session,grant,items})
      return {session,items:items.map(({key,name,site}) => ({key,name,site}))}
    }
    const active = sessions.get(app)
    check(active && active.session === input.session && ctx.apps.isCurrent(app,active.grant) &&
      active.items.some(p => p.key === project && p.site === site),'请重新选择查重项目')
    const page = await directory.catalog({site,project,kind:app === 'tapd' ? 'bug' : '',limit:500})
    current()
    return {items:similar(line(input.title),page.items),synced:page.syncedAt,total:page.total}
  }

  async function handle(action,input,signal) {
    if (action === 'targets') return delivery.targets(input,signal)
    if (action === 'configure') return delivery.configure(input)
    if (action === 'projects' || action === 'catalog') return catalog(action,input,signal)
    if (action === 'list') {
      const items = storage.entries(root).map(([,r]) => ({
        id:r.id,title:r.draft.title || r.draft.notes.slice(0,45),time:r.time,stage:r.stage,
        environment:r.draft.environment,template:r.draft.template,count:r.files.length,question:Boolean(r.draft.question),
      })).sort((a,b) => b.time - a.time)
      return {items,submission:delivery.defaults(),defaults:storage.get('defaults') ?? {},flows:workflows(ctx),stages,templates}
    }
    const id = line(input.id)
    check(/^(?:[a-f0-9-]{36}|[a-f0-9]{64})$/.test(id))
    const key = root + id
    const stored = storage.get(key)
    check(stored || action === 'save','找不到记录')
    if (action === 'issueStatus') return delivery.status(stored,signal)
    if (action === 'open') return stored
    if (action === 'similar') {
      const items = storage.entries(root).filter(([,r]) => r.id !== id && r.draft.title)
        .map(([,r]) => ({id:r.id,title:r.draft.title,status:r.stage}))
      return {items:similar(stored.draft.title,items)}
    }
    if (action === 'media') {
      const file = stored.files.find(f => f.key === input.file)
      check(file && ctx.blobs,'证据不可用')
      return {data:Buffer.from(ctx.blobs.get(file.blob)).toString('base64')}
    }
    check(!busy.has(key) && (stored?.revision ?? 0) === input.revision,'记录已变化，请刷新后核对')
    busy.add(key)
    try {
      const r = stored ?? record(id,input.draft)
      function save() {
        r.time = Date.now()
        r.revision++
        storage.set(key,r)
      }
      if (action === 'prepare') return delivery.prepare(r,input)
      if (action === 'submit') return await delivery.submit(r,input,save,signal)
      if (action === 'launch') {
        await launch(ctx,r,input,save)
        return r
      }
      if (action === 'clearRun') {
        const run = r.runs.find(item => !item.started)
        check(run && input.confirm && !(await ctx.workflows.getEvents(run.id)).length,'请先核对原运行')
        r.runs = r.runs.filter(item => item !== run)
      } else if (action === 'save') {
        r.draft = cleanDraft(input.draft)
        if (input.remember === true) storage.set('defaults',{environment:r.draft.environment,template:r.draft.template})
      } else if (action === 'review') {
        const stage = input.stage
        const note = line(input.note,2000)
        check(stages.includes(stage) && stage !== r.stage,'请选择不同的状态')
        if (stage === '回归失败') check(note,'请填写回归失败原因')
        r.reviews.push({time:Date.now(),stage,note,environment:r.draft.environment})
        r.stage = stage
        r.draft.reviewNote = ''
        r.draft.nextStage = ''
      } else if (action === 'add' || action === 'replace') {
        const {mime,data} = input
        check(ctx.blobs && extensions.has(mime) && typeof data === 'string' && data.length <= 22*1024*1024,'媒体服务不可用或文件格式不支持')
        const bytes = Buffer.from(data,'base64')
        check(matchesMedia(bytes,mime),'文件内容与媒体格式不匹配')
        const file = {key:randomUUID(),mime,size:bytes.length,blob:createHash('sha256').update(bytes).digest('hex'),
          role:line(input.role ?? '',32),source:line(input.source ?? '',2048)}
        if (action === 'replace') {
          const index = r.files.findIndex(f => f.key === input.file)
          check(index >= 0 && r.files[index].mime.startsWith('image/') && mime.startsWith('image/'))
          r.files[index] = {...r.files[index],blob:file.blob,mime,size:file.size}
        } else r.files.push(file)
        checkFiles(r.files)
        ctx.blobs.put(bytes)
      } else if (action === 'role') {
        const file = r.files.find(item => item.key === input.file)
        check(file && file.mime.startsWith('image/'))
        file.role = line(input.role,32)
      } else if (action === 'remove') {
        r.files = r.files.filter(f => f.key !== input.file)
      } else if (action === 'order') {
        const ordered = input.keys.map(key => r.files.find(f => f.key === key))
        check(ordered.length === r.files.length && ordered.every(Boolean) && new Set(ordered).size === ordered.length)
        r.files = ordered
      } else if (action === 'derive') {
        // 合并、拆分均生成副本，避免跨多条存储写入时破坏原始证据。
        check(Array.isArray(input.records) && input.records.length > 0 && input.records.length <= 12)
        const copy = record(randomUUID(),{...input.draft,nextStage:'',reviewNote:''})
        for (const ref of input.records) {
          const source = storage.get(root + line(ref.id))
          check(source && source.revision === ref.revision,'来源记录已变化，请刷新')
          for (const file of source.files) {
            if (ref.keys.includes(file.key) && !copy.files.some(f => f.blob === file.blob)) copy.files.push({...file,key:randomUUID()})
          }
        }
        checkFiles(copy.files)
        copy.revision = 1
        storage.set(root + copy.id,copy)
        return copy
      } else throw new ReportError('未知操作')
      save()
      return r
    } finally { busy.delete(key) }
  }

  ctx.server.route('POST','/api/bug-report/:action',async req => {
    if (!ctx.apps) return {problem:'请启用 Apps 服务'}
    ctx.apps.checkRequest(req)
    req.response.setHeader('cache-control','no-store')
    try { return await handle(req.params.action,req.body,req.signal) }
    catch (error) { return {problem:error instanceof ReportError ? error.message : '操作未完成，请刷新后核对本地记录'} }
  })
}
