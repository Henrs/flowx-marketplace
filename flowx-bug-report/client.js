import { submissionView } from './client.modules/submission.js'
import { annotate, compare } from './client.modules/media.js'
import { styles } from './client.modules/style.js'
import { analyze } from './client.modules/analysis.js'

export const inject = ['slots','shell']
const pinKey = 'pinToNavigation'
const lens = 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 5 5M8.5 10a2 2 0 0 1 4 0v1.5a2 2 0 0 1-4 0Zm0 0H7m5.5 0H14m-5.5 2-1 1m5-1 1 1m-4-5-1-1m3 1 1-1'

// 顶部插槽只能在客户端插件初始化时注册。Apps 入口始终存在，固定只是额外的快捷方式。
export async function apply(ctx) {
  const pinned = (await ctx.storage.get(pinKey).catch(() => false)) === true
  function mount(props) {
    const view = page(ctx,pinned,props)
    const dispose = ctx.effect(() => view.dispose)
    return {node:view.node,dispose,restoreOnReturn:true}
  }
  const render = () => mount({})
  render.openOnConnect = true
  ctx.provide('apps.view.bug-report',render)
  if (pinned) ctx.shell.registerPage({
    id:'bug-report',label:'缺陷助手',order:32,sidebar:true,iconPath:lens,
  },mount)
}

function el(tag, cls = '', text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
function group(cls,...children) {
  const box = el('div',cls)
  box.append(...children)
  return box
}
function label(title,control) {
  const node = el('label','',title)
  node.append(control)
  return node
}
function choice(title,entries,value) {
  const node = el('select')
  node.setAttribute('aria-label',title)
  for (const [key,text] of entries) node.add(new Option(text,key))
  if (value !== undefined) node.value = value
  return node
}
function field(value,rows = 0) {
  const node = el(rows ? 'textarea' : 'input')
  if (rows) node.rows = rows
  node.value = value ?? ''
  return node
}
function bytesUrl(file,data) {
  const bytes = Uint8Array.from(atob(data),c => c.charCodeAt(0))
  return URL.createObjectURL(new Blob([bytes],{type:file.mime}))
}
function read(file) {
  return new Promise((resolve,reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(new Error('无法读取附件'))
    reader.readAsDataURL(file)
  })
}

// 编辑和证据变更共享同一份草稿版本。队列只串行本页写入，跨窗口冲突由主机拒绝。
function page(ctx,pinned,{sidebar,closeSidebar}) {
  const node = el('section','br-page')
  const side = el('div','br-side')
  const status = el('div','br-status')
  status.setAttribute('role','status')
  const content = el('div','br-grid')
  const dialog = el('dialog')
  const recover = el('button','','放弃未保存修改并刷新')
  recover.hidden = true
  recover.onclick = () => {
    if (busy || !window.confirm('确定放弃本窗口尚未保存的修改并重新加载？')) return
    dirty = false
    recover.hidden = true
    void run(connect)
  }
  const cancel = el('button','','停止等待')
  cancel.hidden = true
  const lifetime = new AbortController()
  const {signal} = lifetime
  const filter = choice('记录状态',[['','全部状态']])
  const selected = new Set()
  const search = field('')
  search.placeholder = '搜索标题、环境或模板'
  search.setAttribute('aria-label',search.placeholder)
  const records = el('div','br-stack')
  const head = group('br-head',el('h1','br-grow','缺陷助手'))
  side.append(el('strong','','记录列表'),search,filter,records)
  // Apps 侧栏由分类目录占用，记录筛选放进独立弹窗，避免替换宿主的导航。
  const library = el('dialog','br-library')
  if (sidebar) sidebar.append(side)
  else {
    library.setAttribute('aria-label','记录列表')
    library.append(button('关闭',() => library.close()),side)
    head.append(button('记录列表',() => {
      library.showModal()
      side.inert = false
      search.focus()
    }))
    closeSidebar = () => library.close()
  }
  const pin = button('',async () => {
    const value = pin.getAttribute('aria-pressed') !== 'true'
    try { await ctx.storage.set(pinKey,value) }
    catch { throw new Error('无法保存导航偏好，请重试') }
    readVersion++
    showPin(value)
  })
  const reload = button('重新加载生效',() => {
    if (window.confirm('将重新加载整个 Flowx 窗口，请先保存其他页面的修改。继续？')) window.location.reload()
  })
  function showPin(value) {
    pin.textContent = value ? '取消固定' : '固定到顶部'
    pin.setAttribute('aria-pressed',String(value))
    reload.hidden = value === pinned
  }
  showPin(pinned)
  const delivery = submissionView({el,group,label,choice,field,button,api,dialog,tell,signal,
    context:() => ({list,report}),accept(saved) { report = saved; if (saved.revision) updateItem(); render() }})
  head.append(button('提交设置',() => delivery.configure()),button('统计',statistics),button('批量整理',batch),button('刷新',connect),pin,button('＋ 新建',() => open(),true))
  node.append(el('style','',styles),head,group('br-row br-feedback',status,recover,cancel,reload),content,dialog,library)
  let list, report, timer, dirty = false, busy = false, saving = Promise.resolve()
  let media = [], agentProject = '', agentProjects = [], revision = 0
  // 其他窗口保存偏好时更新当前提示，不强制重载正在编辑的页面。
  let readVersion = 0
  async function readPin() {
    const version = ++readVersion
    try {
      const value = await ctx.storage.get(pinKey)
      if (!signal.aborted && version === readVersion) showPin(value === true)
    } catch { /* 保留上次已确认的选择。 */ }
  }
  const unsubscribe = ctx.storage.onChange(key => { if (!key || key === pinKey) void readPin() })
  void readPin()
  function tell(message,error = false) {
    status.textContent = message
    status.dataset.error = String(error)
  }
  function button(text,action,primary = false) {
    const b = el('button',primary ? 'br-primary' : '',text)
    b.type = 'button'
    b.onclick = () => run(action)
    return b
  }
  async function api(action,data = {},keepalive = false) {
    const res = await fetch('/api/bug-report/' + action,{method:'POST',
      headers:{'content-type':'application/json','x-flowx-apps':'1'},keepalive,
      signal:action === 'save' ? undefined : signal,body:JSON.stringify(data)})
    if (!res.ok) throw new Error('连接中断，请刷新后核对结果')
    const result = await res.json()
    if (result.problem) throw new Error(result.problem)
    return result
  }
  function ref() { return {id:report.id,revision:report.revision} }
  function change() {
    dirty = true
    revision++
    clearTimeout(timer)
    tell('正在保存草稿…')
    timer = setTimeout(() => flush().catch(error => tell(error.message,true)),550)
  }
  function flush() {
    clearTimeout(timer)
    saving = saving.catch(() => {}).then(async () => {
      if (!dirty || !report) return
      const stamp = revision
      const saved = await api('save',{...ref(),draft:report.draft,remember:true},signal.aborted).catch(error => {
        recover.hidden = false
        throw error
      })
      recover.hidden = true
      report.revision = saved.revision
      if (stamp === revision) {
        dirty = false
        tell('草稿已保存')
        list.defaults = {environment:saved.draft.environment,template:saved.draft.template}
        updateItem()
      }
    })
    return saving
  }
  async function run(action) {
    if (busy || signal.aborted) return
    busy = true
    head.inert = content.inert = side.inert = true
    try {
      await flush()
      signal.throwIfAborted()
      tell('')
      await action()
    } catch (error) {
      if (!signal.aborted) tell(error.message || '操作失败，请刷新后重试',true)
    } finally {
      head.inert = content.inert = side.inert = busy = false
    }
  }
  function preview(child) {
    dialog.removeAttribute('aria-label')
    const close = el('button','','关闭')
    close.onclick = () => dialog.close()
    dialog.replaceChildren(group('br-stack',close,child))
    dialog.showModal()
  }
  function release() {
    for (const file of media) URL.revokeObjectURL(file.url)
    media = []
  }
  function updateItem() {
    const {id,draft,stage,files} = report
    list.items = [{id,title:draft.title || draft.notes.slice(0,45),stage,environment:draft.environment,
      template:draft.template,count:files.length,question:Boolean(draft.question)},...list.items.filter(item => item.id !== id)]
    history()
  }
  function history() {
    records.replaceChildren()
    const query = search.value.trim().toLowerCase()
    for (const item of list?.items ?? []) {
      if (filter.value && item.stage !== filter.value) continue
      if (![item.title,item.environment,item.template].join(' ').toLowerCase().includes(query)) continue
      const b = button(item.title || '未命名记录',async () => { await open(item.id); closeSidebar?.() })
      b.append(el('small','',[item.question ? '待补充' : item.stage,item.template,item.count + ' 份证据'].join(' · ')))
      b.setAttribute('aria-current',String(item.id === report?.id))
      records.append(b)
    }
    if (!records.childElementCount) records.append(el('small','','暂无匹配记录'))
  }
  search.oninput = history
  filter.onchange = history
  async function connect() {
    list = await api('list')
    if (filter.length === 1) for (const stage of list.stages) filter.add(new Option(stage,stage))
    const active = list.items.find(item => item.id === report?.id)
    await open(active?.id ?? list.items[0]?.id)
  }
  async function open(id) {
    if (!list) throw new Error('请刷新本地记录')
    const next = id ? await api('open',{id}) : {id:crypto.randomUUID(),revision:0,files:[],stage:'草稿',runs:[],reviews:[],
      draft:{environment:'',template:list.templates[0],...list.defaults,locked:[],notes:'',title:'',actual:'',steps:'',expected:''}}
    release()
    selected.clear()
    if (report?.id !== next.id) node.scrollTop = 0
    report = next
    history()
    tell('正在加载记录…')
    const warnings = []
    for (const file of report.files) {
      try {
        const {data} = await api('media',{id:report.id,file:file.key})
        signal.throwIfAborted()
        media.push({...file,url:bytesUrl(file,data)})
      } catch { warnings.push('证据无法读取，请核对原始文件') }
    }
    if (signal.aborted) return
    render()
    tell(warnings.join(' · ') || (report.revision ? '已载入本地记录' : '输入描述或粘贴截图，编辑后自动保存'),warnings.length > 0)
  }
  async function persist() {
    if (!report.revision) { dirty = true; await flush() }
  }
  async function evidenceData(data,mime,role = '',source = '',file = '') {
    await persist()
    signal.throwIfAborted()
    report = await api(file ? 'replace' : 'add',{...ref(),data,mime,role,source,file})
    if (signal.aborted) return
    const item = file ? report.files.find(f => f.key === file) : report.files.at(-1)
    const prior = media.find(f => f.key === file)
    if (prior) URL.revokeObjectURL(prior.url)
    media = media.filter(f => f.key !== file)
    media.push({...item,url:bytesUrl(item,data)})
    render()
    updateItem()
  }
  async function add(files) {
    for (const file of files) {
      if (file.size > 16*1024*1024) throw new Error('单个文件不可超过 16 MiB')
      await evidenceData(await read(file),file.type)
    }
    tell('证据已保存到本机')
  }
  function orderedMedia() {
    return report.files.map(file => media.find(f => f.key === file.key)).filter(Boolean)
  }
  function evidence() {
    const grid = el('div','br-media')
    for (const [index,file] of report.files.entries()) {
      const url = media.find(f => f.key === file.key)?.url
      const box = el('div','br-stack')
      const marked = el('input')
      marked.type = 'checkbox'
      marked.checked = selected.has(file.key)
      marked.onchange = () => marked.checked ? selected.add(file.key) : selected.delete(file.key)
      const title = file.role || '证据 ' + (index+1)
      const size = file.size < 1048576 ? Math.ceil(file.size/1024) + ' KiB' : (file.size/1048576).toFixed(2) + ' MiB'
      box.append(group('br-row',label(title,marked),el('small','',size)))
      if (file.source && file.source !== report.draft.design) box.append(el('small','','设计图来自另一条链接，请核对或移除'))
      if (url && file.mime.startsWith('video/')) {
        const video = el('video')
        video.src = url
        video.controls = true
        video.playsInline = true
        box.append(video,button('提取当前帧',async () => {
          video.pause()
          if (video.readyState < 2) throw new Error('请先播放并暂停到问题发生处')
          const canvas = el('canvas')
          canvas.width = video.videoWidth
          canvas.height = video.videoHeight
          const paint = canvas.getContext('2d')
          if (!paint) throw new Error('无法截取画面')
          paint.drawImage(video,0,0)
          await evidenceData(canvas.toDataURL('image/jpeg',.95).split(',')[1],'image/jpeg','录屏 ' + video.currentTime.toFixed(2) + ' 秒')
        }))
      } else if (url) {
        const img = el('img')
        img.src = url
        img.alt = title
        const zoom = button('',() => preview(img.cloneNode()))
        zoom.append(img)
        box.append(zoom,button('标注 / 遮挡',() => annotate(dialog,url,data => evidenceData(data,'image/png','','',file.key))))
      }
      const controls = group('br-row')
      if (index) controls.append(button('前移',async () => {
        const keys = report.files.map(f => f.key)
        keys.splice(index,1)
        keys.splice(index-1,0,file.key)
        report = await api('order',{...ref(),keys})
        render()
      }))
      controls.append(button('移除',async () => {
        report = await api('remove',{...ref(),file:file.key})
        if (url) URL.revokeObjectURL(url)
        selected.delete(file.key)
        media = media.filter(f => f.key !== file.key)
        updateItem()
        render()
      }))
      if (file.mime.startsWith('image/')) {
        const role = choice('图片用途',[['','普通截图'],['设计参考','设计参考'],['Android','Android'],['iOS','iOS'],['实际截图','实际截图']],file.role)
        if (file.role && !role.value) {
          role.add(new Option(file.role,file.role))
          role.value = file.role
        }
        role.onchange = () => run(async () => {
          report = await api('role',{...ref(),file:file.key,role:role.value})
          const local = media.find(m => m.key === file.key)
          if (local) local.role = role.value
          render()
        })
        box.append(role)
      }
      box.append(controls)
      grid.append(box)
    }
    return grid
  }
  function designTools() {
    const d = report.draft
    const design = field(d.design)
    design.placeholder = '粘贴带节点的 Figma 链接'
    design.maxLength = 2048
    design.oninput = () => {
      const value = design.value.trim()
      const url = URL.parse(value)
      if (value && !(url?.protocol === 'https:' && ['www.figma.com','figma.com'].includes(url.hostname) &&
        !url.username && !url.password && url.searchParams.get('node-id'))) {
        design.setCustomValidity('请填写包含节点的 Figma 链接')
        tell('链接未保存，请粘贴带节点的 Figma 链接',true)
        return
      }
      design.setCustomValidity('')
      d.design = value
      change()
    }
    const load = button('读取设计图',async () => {
        if (!design.reportValidity() || !d.design) throw new Error('请粘贴 Figma 节点链接')
        const res = await fetch('/api/apps/figma/thumbnail',{method:'POST',signal,
          headers:{'content-type':'application/json','x-flowx-apps':'1'},body:JSON.stringify({url:d.design})})
        if (!res.ok) throw new Error('请检查 Figma 插件和选区，或手动添加设计图')
        const data = await res.json()
        if (!data.image || data.format !== 'png') throw new Error('未获取到设计预览')
        d.template = 'UI 还原'
        change()
        await flush()
        await evidenceData(data.image,'image/png','设计参考',d.design)
    })
    const comparison = button('并排 / 叠加',() => {
      const images = orderedMedia().filter(f => f.mime.startsWith('image/'))
      images.sort((a,b) => Number(b.role === '设计参考') - Number(a.role === '设计参考'))
      compare(dialog,images)
    })
    return group('br-stack',label('设计参考',design),group('br-row',load,comparison))
  }
  function editor() {
    const d = report.draft
    const notes = field(d.notes,7)
    notes.placeholder = '例如：从群聊详情返回，列表会短暂闪白。可以继续补充复现条件。'
    notes.maxLength = 12000
    notes.oninput = () => { d.notes = notes.value; change() }
    const env = field(d.environment)
    env.placeholder = '平台 · 设备 · 系统 · 版本 · 环境'
    env.maxLength = 512
    env.oninput = () => { d.environment = list.defaults.environment = env.value; change() }
    const files = el('input')
    files.type = 'file'
    files.accept = 'image/png,image/jpeg,image/webp,video/mp4,video/quicktime,video/webm'
    files.multiple = true
    files.hidden = true
    files.onchange = () => run(() => add([...files.files]))
    const pick = el('button','','＋ 图片或录屏')
    pick.onclick = () => files.click()
    const template = choice('测试模板',list.templates.map(t => [t,t]),d.template)
    template.onchange = () => { d.template = template.value; change() }
    const box = group('br-card',el('h2','','问题记录'),label('测试模板',template),label('测试环境 · 新记录沿用',env),
      label('描述问题',notes),group('br-row',pick,files,el('small','','可粘贴或拖入 · 最多 6 个，单个 16 MiB，合计 32 MiB')),evidence(),
      button('勾选证据另存为独立记录',async () => {
        if (!selected.size) throw new Error('请先选择要拆分的证据')
        await derive([{...ref(),keys:[...selected]}],{environment:d.environment,template:d.template,notes:d.notes})
      }),designTools())
    box.ondragover = e => e.preventDefault()
    box.ondrop = e => { e.preventDefault(); run(() => add([...e.dataTransfer.files])) }
    box.onpaste = e => {
      const items = [...e.clipboardData.files]
      if (items.length) { e.preventDefault(); run(() => add(items)) }
    }
    if (d.question) box.append(group('br-note',el('strong','','请补充'),el('div','',d.question),
      button('已核对，清除追问',async () => { d.question = ''; change(); await flush(); render() })))
    const agent = choice('Agent 项目',[['','选择本地 Agent 项目'],...agentProjects],agentProject)
    agent.onchange = () => { agentProject = agent.value }
    box.append(label('只读 Codex 会话',agent),el('small','','整理时会把描述、截图和录屏抽帧发送给模型并保留会话。请先移除敏感信息。'),
      group('br-row',button('手动填入预览',async () => {
        if (!d.title) d.title = d.notes.trim().split('\n')[0].slice(0,250)
        if (!d.actual) d.actual = d.notes
        change()
        await flush()
        render()
      }),button('AI 整理',async () => {
        if (!agentProject) throw new Error('请选择已登记的 Agent 项目')
        if (report.files.length !== media.length) throw new Error('有证据未加载，请核对后再整理')
        if (!d.notes?.trim() && !media.length) throw new Error('请添加描述或证据')
        tell('正在提取证据并等待 Codex 整理…')
        const wait = new AbortController()
        cancel.hidden = false
        cancel.onclick = () => wait.abort()
        let warnings
        try {
          warnings = await analyze(agentProject,d,orderedMedia(),AbortSignal.any([signal,wait.signal]))
        } catch {
          throw new Error(wait.signal.aborted ? '已停止等待。已发送的任务可在 Agent 会话中查看或中断' : 'AI 整理未完成，请检查 Agent 会话或手动填写')
        } finally {
          cancel.hidden = true
          cancel.onclick = null
        }
        change()
        await flush()
        render()
        const matches = content.querySelector('[data-matches]')
        if (matches && d.title) await reviewDuplicates(matches).catch(() => {
          matches.textContent = '查重暂不可用，请手动核对'
        })
        tell(warnings.join(' · ') || '已整理，请核对记录预览',warnings.length > 0)
      },true)))
    return box
  }
  function editablePreview() {
    const d = report.draft
    const box = group('br-card',el('h2','','记录预览'),el('small','','手动修改的字段会在下次 AI 整理时保留。'))
    if (d.locked.length) box.append(button('允许 AI 再次整理手改字段',async () => {
      d.locked = []
      change()
      await flush()
      render()
    }))
    const matches = el('div','br-stack')
    matches.dataset.matches = 'true'
    for (const [key,name,rows] of [['title','标题',0],['steps','复现步骤',3],['actual','实际结果',3],['expected','预期结果',2]]) {
      const control = field(d[key],rows)
      control.maxLength = rows ? 12000 : 250
      control.oninput = () => {
        d[key] = control.value
        if (!d.locked.includes(key)) d.locked.push(key)
        if (key === 'title') matches.replaceChildren()
        change()
      }
      box.append(label(name,control))
    }
    if (['UI 还原','双端差异'].includes(d.template)) {
      const lines = d.actual.split('\n').filter(v => v.trim())
      if (lines.length > 1) {
        const choices = lines.map(value => {
          const check = el('input')
          check.type = 'checkbox'
          box.append(label(value,check))
          return check
        })
        box.append(button('勾选差异另存副本',async () => {
          const actual = lines.filter((_,i) => choices[i].checked).join('\n')
          if (!actual || lines.join('\n') !== d.actual.split('\n').filter(v => v.trim()).join('\n')) {
            throw new Error('请重新打开记录后勾选最新差异')
          }
          await derive([{...ref(),keys:report.files.map(f => f.key)}],{...d,actual})
        }))
      }
    }
    const reference = field(d.reference)
    reference.maxLength = 512
    reference.oninput = () => { d.reference = reference.value; change() }
    const lookup = group('br-stack')
    box.append(label('关联编号或本地记录',reference),group('br-row',
      button('本地查重',() => reviewDuplicates(matches)),
      ...['tapd','jira'].map(app => button(app === 'tapd' ? '查 TAPD' : '查 Jira',async () => {
        lookup.replaceChildren()
        const {items,session} = await api('projects',{app})
        if (!items.length) throw new Error('暂无可用项目')
        const scope = choice('只读项目',items.map((p,i) => [String(i),[p.name,p.key,p.site].filter(Boolean).join(' · ')]))
        lookup.append(scope,button('查询本地同步的工单',async () => {
          const p = items[Number(scope.value)]
          await reviewDuplicates(matches,{app,session,project:p.key,site:p.site})
        }))
      }))),lookup,matches,button('复制记录文本',async () => {
        await navigator.clipboard.writeText(summary(report))
        tell('已复制记录文本')
      }))
    return box
  }
  function summary(r) {
    const d = r.draft
    return [[d.template,d.title],['状态',r.stage],['环境',d.environment],['问题记录',d.notes],['复现步骤',d.steps],['实际结果',d.actual],
      ['预期结果',d.expected],['参考设计',d.design],['关联记录',d.reference],['待补充',d.question]]
      .filter(([,value]) => value).map(([name,value]) => '【' + name + '】' + value).join('\n\n')
  }
  async function reviewDuplicates(box,target) {
    if (!report.draft.title?.trim()) throw new Error('请先填写标题')
    const result = target ? await api('catalog',{...target,title:report.draft.title}) : await api('similar',ref())
    box.replaceChildren(el('small','',target && !result.synced ? '请在 Apps 同步事项后再查重' :
      (target ? '项目最近 ' + Math.min(500,result.total) + ' 条摘要' : '本地记录') + ' · ' + result.items.length + ' 条相似'))
    for (const item of result.items) {
      const name = target ? [target.app,target.site,target.project,item.id].filter(Boolean).join(' / ') : '本地 / ' + item.id
      const row = group('br-note',el('div','',[target ? item.id : '',item.title,item.status].filter(Boolean).join(' · ')))
      if (!target) row.append(button('查看',async () => preview(el('div','br-note',summary(await api('open',{id:item.id}))))))
      row.append(button('关联到本地记录',async () => {
        report.draft.reference = name
        change()
        await flush()
        render()
      }))
      box.append(row)
    }
  }
  function review() {
    const r = report
    // 证据更新、切换记录或刷新都会重建编辑器，未确认的回归操作跟随草稿保存。
    const stage = choice('变更为',list.stages.map(s => [s,s]),r.draft.nextStage || r.stage)
    const note = field(r.draft.reviewNote,2)
    stage.onchange = () => { r.draft.nextStage = stage.value; change() }
    note.oninput = () => { r.draft.reviewNote = note.value; change() }
    note.maxLength = 2000
    note.placeholder = '测试版本、回归结果或失败原因'
    const box = group('br-card',el('h2','','回归记录 · ' + r.stage),label('变更为',stage),label('本次说明',note),
      button('记录状态变化',async () => {
        await persist()
        report = await api('review',{...ref(),stage:stage.value,note:note.value})
        updateItem()
        render()
      }))
    for (const item of [...r.reviews].reverse()) {
      box.append(group('br-history',el('strong','',item.stage),el('small','',' · ' + new Date(item.time).toLocaleString()),
        el('div','',item.environment),el('div','',item.note)))
    }
    return box
  }
  function flowPanel() {
    const pending = report.runs.find(r => !r.started)
    const box = group('br-card',el('h2','','工作流'))
    if (report.source) box.append(el('small','','来自运行 ' + report.source))
    const flow = choice('工作流',[['','选择分析流程'],...list.flows.map(f => [f.key,f.label])])
    if (!pending && list.flows.length) box.append(flow)
    if (!pending && !list.flows.length) box.append(el('small','','为流程添加「缺陷助手 · 手动分析」入口，连线并开启自动触发后刷新。'))
    else box.append(button(pending ? '核对并继续上次运行' : '启动所选流程',async () => {
      const key = pending?.key ?? flow.value
      if (!key) throw new Error('请选择流程')
      const title = pending?.label ?? flow.selectedOptions[0].text
      if (!window.confirm('运行「' + title + '」？流程将接收标题、环境、状态、步骤和结果，并按该流程配置执行。')) return
      await persist()
      const id = report.id
      try {
        report = await api('launch',{...ref(),workflow:key,confirm:true})
        tell('已启动，请到工作台查看结果')
      } catch (error) {
        await open(id)
        throw error
      }
      render()
    }))
    if (pending) box.append(button('核对后取消未启动任务',async () => {
      report = await api('clearRun',{...ref(),confirm:true})
      render()
    }))
    for (const run of [...report.runs].reverse()) box.append(el('small','',[run.started ? '已启动' : '待核对',run.label,run.id].join(' · ')))
    return box
  }
  function statistics() {
    const items = list.items
    const box = group('br-stack',el('h2','','本地记录 · 共 ' + items.length + ' 条'))
    for (const key of ['stage','template','environment']) {
      const groups = new Map()
      for (const item of items) {
        const name = item[key] || '未填环境'
        groups.set(name,(groups.get(name) ?? 0)+1)
      }
      box.append(el('div','br-note',[...groups].map(([k,v]) => k + ' · ' + v).join('\n')))
    }
    preview(box)
  }
  async function derive(records,draft) {
    const copy = await api('derive',{...ref(),records,draft})
    dialog.close()
    list = await api('list')
    await open(copy.id)
    tell('已生成副本，原始记录保留')
  }
  // 分组导入逐条保存，失败只影响当前组。合并已有记录时按来源版本复核附件。
  function batch() {
    const files = el('input')
    files.type = 'file'
    files.multiple = true
    files.accept = 'image/png,image/webp,image/jpeg,video/mp4,video/quicktime,video/webm'
    const groups = el('div','br-stack')
    let rows = []
    function populate(items) {
      rows = items.map((file,i) => {
        const input = field(String(i+1))
        input.maxLength = 40
        groups.append(label(file.name,input))
        return {file,input}
      })
    }
    files.onchange = () => { groups.replaceChildren(); populate([...files.files]) }
    const box = group('br-stack',el('h2','','批量整理'),el('small','','拖入或选择多份证据，相同组名归为一条记录。每组最多 6 份。'),files,groups)
    box.ondragover = e => e.preventDefault()
    box.ondrop = e => { e.preventDefault(); groups.replaceChildren(); populate([...e.dataTransfer.files]) }
    const selectedIds = new Set()
    const notice = el('div','br-note','请选择文件或已有记录')
    const actions = group('br-row')
    box.append(actions,notice)
    for (const item of list.items) {
      const mark = el('input')
      mark.type = 'checkbox'
      mark.onchange = () => mark.checked ? selectedIds.add(item.id) : selectedIds.delete(item.id)
      box.append(group('br-row',mark,el('span','br-grow',item.title || '未命名记录'),el('small','',item.count + ' 份证据')))
      mark.setAttribute('aria-label',item.title || '选择记录')
    }
    function action(name,work) {
      const b = el('button','',name)
      b.onclick = () => run(async () => {
        box.inert = true
        dialog.oncancel = event => event.preventDefault()
        try { await work() }
        catch (error) { notice.textContent = error.message }
        finally { box.inert = false; dialog.oncancel = null }
      })
      actions.append(b)
    }
    action('按组保存',async () => {
      const buckets = new Map()
      for (const {file,input} of rows) {
        const name = input.value.trim()
        if (!name) throw new Error('请填写组名')
        if (!buckets.has(name)) buckets.set(name,[])
        buckets.get(name).push(file)
      }
      if (!buckets.size) throw new Error('请添加文件')
      const errors = []
      let saved = 0
      for (const [name,items] of buckets) {
        signal.throwIfAborted()
        try {
          if (items.length > 6 || items.some(f => f.size > 16*1024*1024) ||
            items.reduce((sum,f) => sum+f.size,0) > 32*1024*1024) throw new Error('证据数量或大小超限')
          let r = await api('save',{id:crypto.randomUUID(),revision:0,draft:{...list.defaults,title:'缺陷 · ' + name}})
          for (const file of items) r = await api('add',{id:r.id,revision:r.revision,data:await read(file),mime:file.type})
          saved++
        } catch (error) { errors.push(name + ' · ' + error.message) }
      }
      list = await api('list')
      history()
      dialog.close()
      tell('已保存 ' + saved + ' 组。' + (errors.length ? '以下组请在侧栏核对已保存部分：' + errors.join('，') : ''),errors.length > 0)
    })
    async function chosen() {
      if (!selectedIds.size) throw new Error('请勾选已有记录')
      const result = []
      for (const id of selectedIds) result.push(await api('open',{id}))
      return result
    }
    action('合并为副本',async () => {
      const sources = await chosen()
      if (sources.length < 2) throw new Error('请至少选择两条记录')
      const draft = {...sources[0].draft,locked:[],question:'',title:'合并记录'}
      for (const key of ['notes','steps','actual','expected']) {
        draft[key] = sources.map(r => r.draft[key] ? [r.draft.title,r.draft[key]].join('\n') : '').filter(Boolean).join('\n\n')
      }
      await derive(sources.map(r => ({id:r.id,revision:r.revision,keys:r.files.map(f => f.key)})),draft)
    })
    action('AI 逐条整理',async () => {
      if (!agentProject) throw new Error('请先在记录页选定 Agent 项目')
      const items = await chosen()
      if (!window.confirm('将所选 ' + items.length + ' 条记录的描述、截图和视频抽帧依次发送给模型并保留会话。继续？')) return
      const errors = []
      let done = 0
      const wait = new AbortController()
      const stop = el('button','','停止后续整理')
      stop.onclick = () => wait.abort()
      dialog.prepend(stop)
      try {
        for (const r of items) {
          if (wait.signal.aborted || signal.aborted) break
          notice.textContent = '正在整理 ' + (done+1) + ' / ' + items.length
          const loaded = []
          try {
            for (const f of r.files) {
              const {data} = await api('media',{id:r.id,file:f.key})
              loaded.push({...f,url:bytesUrl(f,data)})
            }
            const warnings = await analyze(agentProject,r.draft,loaded,AbortSignal.any([signal,wait.signal]))
            if (warnings.length) errors.push(r.draft.title + ' · 部分画面未解码')
            await api('save',{id:r.id,revision:r.revision,draft:r.draft})
          } catch { errors.push((r.draft.title || '未命名记录') + ' · 未更新') }
          finally { for (const f of loaded) URL.revokeObjectURL(f.url) }
          done++
        }
      } finally { stop.remove() }
      list = await api('list')
      if (selectedIds.has(report.id)) await open(report.id)
      history()
      dialog.close()
      tell('已处理 ' + done + ' / ' + items.length + ' ' + errors.join('，'),errors.length > 0)
    })
    action('复制所选记录',async () => {
      const items = await chosen()
      await navigator.clipboard.writeText(items.map(summary).join('\n\n---\n\n'))
      notice.textContent = '已复制 ' + items.length + ' 条记录'
    })
    preview(box)
  }
  function render() {
    if (!report) return
    content.replaceChildren(group('br-stack',editor(),flowPanel()),group('br-stack',editablePreview(),delivery.panel(),review()))
    history()
  }
  void run(async () => {
    try {
      const res = await fetch('/api/agent',{signal:AbortSignal.any([signal,AbortSignal.timeout(3000)])})
      if (res.ok) agentProjects = (await res.json()).projects.map(p => [p.id,p.name])
    } catch { /* 手工整理无需 Agent。 */ }
    await connect()
  })
  return {node,dispose() {
    clearTimeout(timer)
    lifetime.abort()
    if (dirty) void flush().catch(() => {})
    release()
    unsubscribe()
    dialog.close()
    library.close()
    side.remove()
    node.remove()
  }}
}
