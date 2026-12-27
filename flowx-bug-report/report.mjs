// 接口只返回插件可公开展示的提示，避免把平台异常、路径或凭据传到页面。
export class ReportError extends Error {}
export function check(ok, message = '请检查测试记录') {
  if (!ok) throw new ReportError(message)
}

export function line(value,max = 512) {
  check(typeof value === 'string' && value.length <= max && !value.includes('\0'),'字段过长或格式不正确')
  return value.trim()
}

export const stages = ['草稿','待复核','待回归','回归通过','回归失败']
export const templates = ['功能异常','UI 还原','双端差异','崩溃','性能问题','回归问题']

// 编辑请求只能更新正文，不能覆盖主机维护的证据、回归历史和运行回执。
export function cleanDraft(input) {
  const d = {}
  for (const key of ['title','environment','notes','steps','actual','expected','question','design','reference']) {
    d[key] = line(input[key] ?? '', key === 'title' ? 250 : ['steps','actual','expected','notes'].includes(key) ? 12000 : key === 'design' ? 2048 : 512)
  }
  d.reviewNote = line(input.reviewNote ?? '',2000)
  d.nextStage = line(input.nextStage ?? '')
  check(!d.nextStage || stages.includes(d.nextStage),'请选择有效状态')
  d.template = input.template ?? templates[0]
  check(templates.includes(d.template))
  d.locked = ['title','steps','actual','expected'].filter(key => input.locked?.includes(key))
  if (d.design) {
    const url = URL.parse(d.design)
    check(url?.protocol === 'https:' && !url.username && !url.password &&
      ['figma.com','www.figma.com'].includes(url.hostname) && url.searchParams.get('node-id'),'请填写带节点的 Figma 设计链接')
  }
  return d
}

// 先核对整组的数量和大小。替换标注图时原图不重复占用本记录配额。
export function checkFiles(files) {
  check(files.length <= 6 && files.every(f => f.size > 0 && f.size <= 16 * 1024 * 1024)
    && files.reduce((total,f) => total + f.size,0) <= 32 * 1024 * 1024,'最多 6 份证据，单个 16 MiB，合计 32 MiB')
  check(new Set(files.map(f => f.blob)).size === files.length,'同一记录已有该文件')
}

// 仅保留候选摘要。匹配分数不自动改变记录关联。
export function similar(title, items) {
  function pairs(text) {
    const s = Array.from(text.toLowerCase().replace(/【[^】]*】|[^\p{L}\p{N}]/gu, ''))
    return new Set(s.slice(1).map((char,i) => s[i] + char))
  }
  const query = pairs(title)
  return items.map(({id,title,status = ''}) => {
    const words = pairs(title)
    const common = [...query].filter(word => words.has(word)).length
    return {id,title,status,score:2 * common / Math.max(1,words.size + query.size)}
  }).filter(row => row.score >= 0.28).sort((a,b) => b.score - a.score).slice(0,5)
}
