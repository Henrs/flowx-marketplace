// 在另一个 Flowx 页面插件的视图里复用。传入导入「自定义汇报」后分配的工作流 ID。
export function reportPage(ctx, definitionId, template, labels) {
  const feishu = ctx.get('feishu')
  if (!feishu) throw new Error('请先启用飞书插件。')
  const node = document.createElement('section')
  node.className = 'fx-scroll'
  node.style.cssText = 'box-sizing:border-box; height:100%; padding:20px; max-width:760px; margin:auto'
  const title = document.createElement('h2')
  title.textContent = template
  node.append(title)
  const state = document.createElement('p')
  const pending = document.createElement('div')
  const controller = new AbortController()
  const { signal } = controller
  const controls = labels.map((name) => {
    const label = document.createElement('label')
    const input = document.createElement('textarea')
    input.className = 'fx-scroll'
    input.rows = 3
    input.style.cssText = 'box-sizing:border-box; display:block; width:100%; margin:6px 0 16px; resize:vertical'
    label.append(name, input)
    node.append(label)
    return input
  })
  function button(title, act) {
    const button = document.createElement('button')
    button.className = 'fx-btn'
    button.textContent = title
    button.type = 'button'
    button.onclick = async () => {
      button.disabled = true
      try {
        await act()
      } catch (e) {
        state.textContent = e.message
      } finally {
        button.disabled = false
      }
    }
    return button
  }
  let runId
  const begin = button('填写飞书草稿', async () => {
    if (runId) return
    const rules = controls.map((item, i) => ({ label: labels[i], value: item.value }))
    const result = await feishu.start(definitionId, { template, rules }, signal)
    runId = result.runId
    state.textContent = '正在填写，完成后点「查看进度」。'
    for (const input of controls) input.readOnly = true
    begin.hidden = true
    refresh.hidden = false
  })
  const refresh = button('查看进度', async () => {
    const run = await feishu.read(runId, signal)
    const status = {
      running: '正在填写',
      waiting: '请核对草稿',
      completed: '已结束',
      cancelled: '已取消',
      clicked: '已点击提交，请核对飞书记录',
      interrupted: '操作中断，请先核实飞书记录',
      failed: '操作失败',
    }
    state.textContent = run.error?.message || status[run.output?.state] || status[run.status] || run.status
    if (run.status !== 'waiting') {
      pending.replaceChildren()
      return
    }
    const review = await feishu.review(runId, signal)
    if (!review) return
    const preview = document.createElement('pre')
    preview.style.cssText = 'white-space:pre-wrap; overflow-wrap:anywhere'
    preview.textContent = [
      review.template,
      ...review.context,
      ...review.fields.map(({ label, value }) => label + '\n' + value),
      '请核对接收人、周期与内容。提交后本人无法撤回。',
    ].join('\n\n')
    async function decide(approved) {
      pending.replaceChildren()
      await review.decide(approved, signal)
      state.textContent = '已应答，请查看运行结果。'
    }
    pending.replaceChildren(
      preview,
      button('取消', () => decide(false)),
      button('确认提交', () => decide(true)),
    )
  })
  refresh.hidden = true
  state.setAttribute('role', 'status')
  node.append(begin, refresh, state, pending)
  return { node, dispose: () => controller.abort() }
}
