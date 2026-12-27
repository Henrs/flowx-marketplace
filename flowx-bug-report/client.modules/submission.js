// 设置与单次提交共用表单。切换平台时丢弃旧项目和异步结果。
export function submissionView({el,group,label,choice,field,button,api,dialog,tell,signal,context,accept}) {
  const names = {local:'仅本地保存',tapd:'TAPD',jira:'Jira'}
  const apiHint = '提交 Bug 和上传附件需要在 Apps → TAPD 中使用 API 连接（个人令牌）。扫码连接仍可查重。'
  function show(title,...children) {
    dialog.setAttribute('aria-label',title)
    const close = el('button','','取消')
    close.onclick = () => dialog.close()
    dialog.replaceChildren(group('br-stack',group('br-row',el('h2','',title),close),...children))
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
  }

  function configure(defaults = true) {
    const {list,report} = context()
    const saved = list.submission
    const platform = choice('提交平台',Object.entries(names),saved.app)
    const area = el('div','br-stack')
    const message = el('div','br-status')
    message.setAttribute('role','status')
    let version = 0
    show(defaults ? '提交设置' : '提交 Bug',label('提交平台',platform),message,area)
    dialog.onclose = () => { version++ }
    const finish = values => async () => {
      const config = values()
      if (!config) return
      dialog.inert = true
      try {
        if (defaults) {
          list.submission = await api('configure',config)
          dialog.close()
          accept(report)
          tell('提交设置已保存')
        } else {
          const preview = await api('prepare',{id:report.id,revision:report.revision,...config})
          if (dialog.open && !signal.aborted) confirmSubmission(preview,report)
        }
      } catch (error) {
        message.textContent = error.message
        message.dataset.error = 'true'
        dialog.scrollTop = 0
      } finally { dialog.inert = false }
    }
    async function load() {
      const current = ++version
      const app = platform.value
      area.replaceChildren()
      message.dataset.error = 'false'
      if (app === 'local') {
        message.textContent = '草稿自动保存到本机。选择 TAPD 或 Jira 后，可在提交前核对内容。'
        if (defaults) area.append(button('保存设置',finish(() => ({app})),true))
        return
      }
      message.textContent = '正在读取 Apps 连接和项目…'
      if (app === 'tapd') area.append(el('small','',apiHint))
      let result
      try { result = await api('targets',{app}) }
      catch (error) {
        if (version === current) {
          message.textContent = error.message
          message.dataset.error = 'true'
        }
        return
      }
      if (current !== version || signal.aborted || !dialog.open) return
      area.replaceChildren()
      message.textContent = names[app] + ' · ' + result.account
      if (result.readOnly) { area.append(el('div','br-note',apiHint)); return }
      if (!result.items.length) { area.append(el('small','','未找到可用项目，请在 Apps 检查连接及项目权限。')); return }
      const config = saved.app === app && saved.account === result.account ? saved : {}
      const project = choice('提交项目',[['','请选择项目'],...result.items.map((p,i) =>
        [String(i),[p.name,p.key,p.site].filter(Boolean).join(' · ')])])
      const index = result.items.findIndex(p => p.key === config.project && p.site === config.site)
      if (index >= 0) project.value = String(index)
      const fields = el('div','br-stack')
      area.append(label('提交项目',project),fields)
      function selectProject() {
        fields.replaceChildren()
        const target = result.items[project.value]
        if (!target) return
        if (!target.writable) { fields.append(el('div','br-note','请在 Apps 重新授权 Jira 写入权限。')); return }
        const d = target === result.items[index] ? config : {}
        const tapd = app === 'tapd'
        const controls = {}
        function add(key,title,options) {
          const input = options ? choice(title,[['','平台默认'],...options],d[key] || '') : field(d[key] || '')
          controls[key] = input
          fields.append(label(title,input))
        }
        if (!tapd) {
          add('issueType','缺陷类型名称')
          controls.issueType.value ||= 'Bug'
        }
        add('owner',tapd ? '处理人账号' : '处理人 · Cloud 填 accountId，私有站点填用户名')
        add('module',tapd ? '模块' : '组件名称')
        add('iteration',tapd ? '迭代编号' : '修复版本名称')
        add('priority',tapd ? '优先级' : '优先级名称',tapd && [['urgent','紧急'],['high','高'],['medium','中'],['low','低']])
        add('severity',tapd ? '严重程度' : '严重程度 · 写入描述',tapd && [['fatal','致命'],['serious','严重'],['normal','一般'],['prompt','提示'],['advice','建议']])
        const attachments = el('input')
        attachments.type = 'checkbox'
        attachments.checked = d.attachments === true
        const flow = choice('提交后工作流',[['','不触发'],...list.flows.map(f => [f.key,f.label])],d.workflow || '')
        fields.append(group('br-row',label('提交时上传全部证据',attachments)),label('提交后工作流',flow))
        if (d.workflow && !flow.value) fields.append(el('small','','原工作流已变更，请重新选择。'))
        fields.append(button(defaults ? '保存设置' : '查看提交预览',finish(() => ({
          app,project:target.key,site:target.site,selection:result.selection,attachments:attachments.checked,workflow:flow.value,
          ...Object.fromEntries(Object.entries(controls).map(([key,input]) => [key,input.value])),
        })),true))
      }
      project.onchange = selectProject
      selectProject()
    }
    platform.onchange = load
    void load()
  }

  function confirmSubmission(preview,report) {
    const {config:c,text,title,files,token} = preview
    const name = names[c.app]
    const details = [c.issueType,c.owner,c.module,c.iteration,c.priority,c.severity]
    const labels = ['类型','处理人','模块 / 组件','迭代 / 版本','优先级','严重程度']
    const summary = details.map((v,i) => v && labels[i] + ' · ' + v).filter(Boolean)
    show('确认提交到 ' + name,
      el('strong','',[c.account,c.site,c.projectName,c.project].filter(Boolean).join(' · ')),
      el('small','',summary.join('，') || '使用平台默认字段'),el('strong','',title),el('div','br-note',text),
      el('div','',files.length ? '上传全部证据（' + files.length + '） · ' + files.join('、') : '不上传附件'),
      el('div','',c.flowLabel ? '建单后启动工作流 · ' + c.flowLabel + '，将传入缺陷内容及工单编号。' : '不触发工作流'),
      button('确认提交到 ' + name,async () => {
        dialog.close()
        tell('正在提交，请勿重复操作…')
        try {
          accept(await api('submit',{id:report.id,revision:report.revision,token,confirm:true}))
          tell('已建单，请查看提交回执')
        } catch (error) {
          const saved = await api('open',{id:report.id})
          accept(saved)
          throw error
        }
      },true))
  }

  function panel() {
    const {list,report} = context()
    const c = list.submission
    const s = report.submission
    const box = group('br-card',el('h2','',s ? '提交回执' : '提交 Bug'))
    if (!s) {
      box.append(el('small','',c.app === 'local' ? '默认仅保存在本机，AI 整理不会自动提交。' :
        names[c.app] + ' · ' + c.projectName + ' · ' + c.project),
        button('选择目标并预览',() => {
          if (!report.draft.title.trim() || !report.draft.actual.trim()) throw new Error('请先填写标题和实际结果')
          configure(false)
        },true))
    } else if (!s.id) box.append(el('div','br-note','建单结果待核对，请在 ' + names[s.app] + ' 项目 ' + s.project + ' 中检查，避免重复提交。'))
    else {
      const state = el('small')
      box.append(el('strong','',names[s.app] + ' · ' + s.project + ' · ' + s.id),el('small','','后续编辑仅保存在本机。'))
      if (s.url) {
        const link = el('a','','打开工单')
        link.href = s.url
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        box.append(link)
      }
      if (s.pending.length) box.append(el('div','br-note','附件未确认，请在工单核对并补传 · ' + s.pending.join('、')))
      if (s.flowFailed) box.append(el('div','br-note','工作流未确认，请核对运行回执。'))
      box.append(button('查询工单状态',async () => { state.textContent = (await api('issueStatus',{id:report.id})).status }),state)
    }
    return box
  }
  return {configure,panel}
}
