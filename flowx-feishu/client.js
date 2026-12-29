export const inject = []

// Pages use the normal Flowx run and wait endpoints. No independent desktop write endpoint.
export function service(request = fetch) {
  async function call(path, signal, body) {
    const response = await request('/api/' + path, {
      signal,
      cache: 'no-store',
      ...(body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
    })
    const data = await response.json()
    if (!response.ok) throw new Error(data.error?.message || data.message || '工作流请求失败')
    return data
  }
  return Object.freeze({
    start(definitionId, input, signal) {
      return call('runs', signal, { definitionId, input })
    },
    async read(runId, signal) {
      const { run } = await call('runs/' + encodeURIComponent(runId), signal)
      return run
    },
    async review(runId, signal) {
      const { run } = await call('runs/' + encodeURIComponent(runId), signal)
      if (run.status !== 'waiting' || run.wait?.node !== 'feishu.reportReview') return null
      const { waitId, payload } = run.wait
      return {
        ...payload,
        decide(approved, signal) {
          if (typeof approved !== 'boolean') throw new Error('请明确选择提交或取消。')
          return call('waits/' + encodeURIComponent(waitId) + '/resume', signal, { payload: approved })
        },
      }
    },
  })
}

export function apply(ctx) {
  ctx.provide('feishu', service())
  ctx.provide('apps.view.feishu-desktop', ({ app, el, icon, button, post, manage }) => {
    const node = el('section')
    const head = el('header', 'fx-apps-row')
    const info = el('div', 'fx-apps-info')
    const state = el('div', 'fx-apps-state', '正在检测飞书…')
    state.setAttribute('role', 'status')
    state.style.minBlockSize = '2.8em'
    state.style.lineHeight = '1.4'
    info.append(el('h1', '', '飞书'), state)
    const controller = new AbortController()
    async function detect() {
      refresh.disabled = true
      try {
        const { ok, result } = await post(app, 'details', {}, controller.signal)
        if (!ok) throw new Error()
        state.classList.toggle('connected', result.running && result.accessibility)
        state.textContent = [
          result.running ? '飞书运行中' : '请打开飞书',
          result.accessibility ? '辅助功能已开启' : '辅助功能未开启',
        ].join(' · ')
      } catch {
        state.classList.remove('connected')
        if (!controller.signal.aborted) state.textContent = '检测失败，请检查连接'
      } finally {
        refresh.disabled = false
      }
    }
    const refresh = button('重新检测', '', detect)
    head.append(icon(app.icon), info, refresh, button('管理', '', manage))
    const group = el('div', 'fx-apps-group')
    function row(name, text) {
      const item = el('div', 'fx-apps-row')
      const body = el('div', 'fx-apps-info')
      body.append(el('strong', '', name), el('p', '', text))
      item.append(body)
      group.append(item)
    }
    row(
      '读取数据',
      '在画布搜索「飞书」。读取选区、页面或文档，用「解析表格」整理数据。没有辅助功能权限时可用「等我复制」。',
    )
    row(
      '填写汇报',
      '在飞书打开「汇报 → 写汇报」并选择模板。用「添加栏目」或「编排汇报」组织内容，接到「填写汇报」。',
    )
    row('确认与提交', '将「确认汇报」直接连到「提交汇报」。先核对账号、周期、接收人和正文，提交后本人无法撤回。')
    row(
      '本机权限',
      '在 macOS 系统设置的「隐私与安全性 → 辅助功能」允许启动主机的应用。切换组织后请重新核对目标窗口。',
    )
    node.append(head, group)
    void detect()
    return {
      node,
      dispose() {
        controller.abort()
      },
    }
  })
}
