import { randomUUID } from 'node:crypto'
import { check, line, ReportError } from './report.mjs'

const local = {app:'local'}
const preference = 'submission'
const changed = '账号或项目已变化，请重新选择提交目标'
const rejected = '平台拒绝建单，请核对权限、必填字段和项目配置'
const uncertain = '未收到有效回执，请先在平台核对，避免重复提交'

// 只信任 Apps 已验证的站点。扫码会话和只读授权不能用于开放接口写入。
function writable(app,grant,site) {
  if (app === 'tapd') return grant.method === 'token'
  return grant.resourceIds.includes(site) && (grant.method === 'token' ||
    grant.method === 'oauth' && grant.writableResourceIds?.includes(site) === true)
}

function jiraSite(grant,site) {
  return grant.method === 'token' ? grant.fields.url : grant.issuer
}

function endpoint(grant,config) {
  if (config.app === 'tapd') return 'https://api.tapd.cn/'
  return (jiraSite(grant,config.site) ?? 'https://api.atlassian.com/ex/jira/' + encodeURIComponent(config.site)) + '/rest/api/2/'
}

async function request(grant,config,path,body,signal) {
  const account = grant.method === 'token' && grant.fields.account
  const authorization = account ? 'Basic ' + Buffer.from(account + ':' + grant.accessToken).toString('base64')
    : 'Bearer ' + grant.accessToken
  const headers = {authorization,accept:'application/json'}
  if (body instanceof FormData) {
    if (config.app === 'jira') headers['X-Atlassian-Token'] = 'no-check'
  } else if (typeof body === 'string') headers['content-type'] = 'application/json'
  return fetch(endpoint(grant,config) + path,{method:body ? 'POST' : 'GET',headers,body,redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(body instanceof FormData ? 60000 : 20000)])})
}

// 提交内容仅来自已保存的预览，不将原始笔记、会话和本地关联带到平台。
function description(d,c) {
  return [['模板',d.template],['环境',d.environment],['复现步骤',d.steps],['实际结果',d.actual],
    ['预期结果',d.expected],['设计参考',d.design],['严重程度',c.app === 'jira' && c.severity]]
    .filter(([,v]) => v).map(([k,v]) => '【' + k + '】\n' + v).join('\n\n')
}

function payload(grant,c,title,text) {
  if (c.app === 'tapd') {
    const html = text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('\n','<br>')
    const body = new URLSearchParams({workspace_id:c.project,title,description:html})
    for (const [key,value] of Object.entries({current_owner:c.owner,module:c.module,iteration_id:c.iteration,
      priority_label:c.priority,severity:c.severity})) if (value) body.set(key,value)
    return body
  }
  const fields = {project:{key:c.project},summary:title,description:text,issuetype:{name:c.issueType}}
  const cloud = grant.method === 'token' ? new URL(c.site).hostname.endsWith('.atlassian.net') : !grant.issuer
  if (c.owner) fields.assignee = cloud ? {accountId:c.owner} : {name:c.owner}
  if (c.priority) fields.priority = {name:c.priority}
  if (c.module) fields.components = [{name:c.module}]
  if (c.iteration) fields.fixVersions = [{name:c.iteration}]
  return JSON.stringify({fields})
}

async function upload(ctx,grant,c,id,file,name,signal) {
  const form = new FormData()
  if (c.app === 'tapd') {
    form.set('workspace_id',c.project)
    form.set('type','bug')
    form.set('entry_id',id)
  }
  form.set('file',new Blob([ctx.blobs.get(file.blob)],{type:file.mime}),name)
  const response = await request(grant,c,c.app === 'tapd' ? 'files/upload_attachment' : 'issue/' + id + '/attachments',form,signal)
  if (!response.ok) return false
  const data = await response.json()
  return c.app === 'tapd' ? String(data.status) === '1' : Boolean(data[0]?.id)
}

// 每次选择和确认都绑定当前授权。短期票据仅驻留主机内存，重启后必须重新核对。
export function submissions(ctx,flows,launch,extensions) {
  const tickets = new Map()
  function issue(value) {
    for (const [key,item] of tickets) if (item.until <= Date.now()) tickets.delete(key)
    if (tickets.size >= 100) tickets.delete(tickets.keys().next().value)
    const token = randomUUID()
    tickets.set(token,{...value,until:Date.now() + 600000})
    return token
  }
  function ticket(token,kind) {
    const item = tickets.get(token)
    check(item?.kind === kind && item.until > Date.now() && ctx.apps.isCurrent(item.app,item.grant),changed)
    return item
  }
  function settings(input) {
    const {app} = input
    if (app === 'local') return local
    const item = ticket(input.selection,'selection')
    const p = item.items.find(row => row.key === input.project && row.site === input.site)
    check(item.app === app && p,changed)
    const c = {app,site:p.site,project:p.key,projectName:p.name,account:item.grant.label,attachments:input.attachments === true}
    for (const k of ['owner','module','priority','severity','iteration','workflow']) c[k] = line(input[k] ?? '')
    if (app === 'jira') c.issueType = line(input.issueType ?? '') || 'Bug'
    else {
      check(!c.iteration || /^\d+$/.test(c.iteration),'请输入 TAPD 迭代编号')
      check(['','urgent','high','medium','low'].includes(c.priority) && ['','fatal','serious','normal','prompt','advice'].includes(c.severity))
    }
    const flow = flows(ctx).find(f => f.key === c.workflow)
    check(!c.workflow || flow,'工作流已变化，请刷新后重新选择')
    c.flowLabel = flow?.label ?? ''
    return c
  }
  return {
    defaults:() => ctx.storage.get(preference) ?? local,
    async targets({app},signal) {
      check(app === 'tapd' || app === 'jira')
      const grant = await ctx.apps.connection(app)
      const directory = ctx.get('projects:' + app)
      check(grant && directory,'请先在 Apps 连接 ' + (app === 'tapd' ? 'TAPD' : 'Jira'))
      const readOnly = app === 'tapd' && grant.method !== 'token'
      if (readOnly) return {account:grant.label,readOnly,items:[]}
      const rows = await directory.projects()
      signal.throwIfAborted()
      check(ctx.apps.isCurrent(app,grant),changed)
      const items = rows.filter(p => app === 'tapd' ? /^\d+$/.test(p.key) :
        grant.resourceIds.includes(p.site) && /^[A-Z][A-Z0-9_]*$/.test(p.key))
        .map(({key,name,site}) => ({key,name,site:site ?? '',writable:writable(app,grant,site)}))
      return {selection:issue({kind:'selection',app,grant,items}),account:grant.label,items}
    },
    configure(input) {
      const c = settings(input)
      ctx.storage.set(preference,c)
      return c
    },
    prepare(r,input) {
      check(!r.submission,'已有提交记录，请先核对回执')
      check(r.draft.title && r.draft.actual,'请填写标题和实际结果')
      const c = settings(input)
      check(c.app !== 'local','请选择提交平台')
      const {grant} = ticket(input.selection,'selection')
      check(writable(c.app,grant,c.site),c.app === 'tapd' ? '提交 Bug 和上传附件需要在 Apps → TAPD 中使用 API 连接' : '请在 Apps 重新授权 Jira 写入权限')
      const text = description(r.draft,c)
      const files = c.attachments ? r.files.map((f,i) => 'evidence-' + (i+1) + '.' + extensions.get(f.mime)) : []
      check(!c.workflow || !r.runs.some(run => !run.started),'请先核对上次工作流运行')
      const token = issue({kind:'submit',app:c.app,grant,c,id:r.id,revision:r.revision,text,files})
      return {token,config:c,title:r.draft.title,text,files}
    },
    async submit(r,input,save,signal) {
      check(input.confirm === true && !r.submission,'请先核对提交内容和回执')
      const {id,revision,grant,c,text,files} = ticket(input.token,'submit')
      check(r.id === id && r.revision === revision && writable(c.app,grant,c.site),changed)
      check(!c.workflow || flows(ctx).some(f => f.key === c.workflow),'工作流已变化，请重新确认')
      const tapd = c.app === 'tapd'
      const body = payload(grant,c,r.draft.title,text)
      signal.throwIfAborted()
      tickets.delete(input.token)
      // 先保存写入意图。超时、断线或进程退出后禁止自动重发。
      const receipt = {app:c.app,project:c.project,site:c.site,time:Date.now(),pending:files.slice(),id:'',url:''}
      r.submission = receipt
      save()
      try {
        const res = await request(grant,c,tapd ? 'bugs' : 'issue',body,signal)
        const data = await res.json().catch(() => null)
        if ([400,401,403,404,422].includes(res.status) || (res.ok && tapd && String(data?.status) === '0')) {
          delete r.submission
          save()
          throw new ReportError(rejected)
        }
        check(res.ok,uncertain)
        if (tapd) {
          const bug = data?.data?.Bug ?? data?.data
          check(String(data?.status) === '1' && /^\d+$/.test(bug?.id) && (typeof bug.id === 'string' || Number.isSafeInteger(bug.id)) &&
            (!bug.workspace_id || String(bug.workspace_id) === c.project),uncertain)
          receipt.id = String(bug.id)
          receipt.url = 'https://www.tapd.cn/' + c.project + '/bugtrace/bugs/view/' + receipt.id
        } else {
          check(typeof data?.key === 'string' && /^[A-Z][A-Z0-9_]*-\d+$/.test(data.key) && data.key.split('-')[0] === c.project,uncertain)
          receipt.id = data.key
          const base = jiraSite(grant,c.site)
          if (base) receipt.url = base + '/browse/' + receipt.id
        }
        save()
      } catch (error) {
        if (error instanceof ReportError) throw error
        throw new ReportError(uncertain)
      }
      // 附件和流程分别记账，后续失败不能把已成功的建单变回可提交状态。
      if (!tapd && !receipt.url && !signal.aborted && ctx.apps.isCurrent(c.app,grant)) {
        // Cloud 授权只暴露站点编号，查询站点地址失败时仍保留工单号。
        try {
          const info = await request(grant,c,'serverInfo',undefined,signal)
          const url = info.ok && URL.parse((await info.json()).baseUrl)
          if (url && url.protocol === 'https:' && url.hostname.endsWith('.atlassian.net') && !url.username && !url.password) {
            receipt.url = url.origin + '/browse/' + receipt.id
            save()
          }
        } catch { /* 工单仍可按编号查询。 */ }
      }
      for (const [index,name] of files.entries()) {
        if (signal.aborted || !ctx.apps.isCurrent(c.app,grant)) break
        if (await upload(ctx,grant,c,receipt.id,r.files[index],name,signal).catch(() => false)) {
          receipt.pending = receipt.pending.filter(n => n !== name)
          save()
        }
      }
      if (c.workflow) {
        receipt.flowFailed = true
        save()
        if (!signal.aborted && ctx.apps.isCurrent(c.app,grant)) {
          try {
            await launch(ctx,r,{workflow:c.workflow,confirm:true},save)
            receipt.flowFailed = false
            save()
          } catch { /* 由现有流程面板核对运行回执。 */ }
        }
      }
      return r
    },
    async status(r,signal) {
      const s = r.submission
      check(s?.id,'请先核对回执')
      const item = await ctx.get('projects:' + s.app).detail({project:s.project,site:s.site,kind:s.app === 'tapd' ? 'bug' : '',issue:s.id})
      signal.throwIfAborted()
      check(item.id === s.id,'请核对平台工单编号')
      return {status:item.status || '暂无状态'}
    },
  }
}
