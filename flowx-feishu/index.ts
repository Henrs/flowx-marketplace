import type { Context } from '@flowx/kernel'
import type {} from '@flowx/apps'
import type {} from '@flowx/runtime'
import type { NodeDefinition, NodeExecutionContext } from '@flowx/sdk'
import { desktop, type Operation } from './src/bridge.ts'
import {
  checkFields,
  column,
  compose,
  extract,
  documentLink,
  history,
  period,
  table,
  weekly,
} from './src/content.ts'

export const inject = ['apps', 'workflows', 'nodes']
const app = 'feishu-desktop'
const review = 'feishu.reportReview'

export function apply(ctx: Context) {
  const { z } = ctx.nodes
  const bridge = desktop()
  ctx.effect(() => bridge.stop)
  const status = z.object({ installed: z.boolean(), running: z.boolean(), accessibility: z.boolean() })
  const probe = async (signal?: AbortSignal) => status.parse(await bridge.call('status', {}, signal))
  // The hot contract only lists open waits. Keep just their IDs for later getWait,
  // including after a restart. The runtime journal remains the authority for approval.
  const key = (runId: string, index: number) => 'review/' + runId + '/' + index
  const approvalWindow = 10 * 60 * 1000
  async function indexReviews() {
    const enabledAt = ctx.storage.get('desktopEnabled')
    if (typeof enabledAt !== 'number') return
    const open = await ctx.workflows.listWaits({ onlyOpen: true })
    if (enabledAt !== ctx.storage.get('desktopEnabled')) return
    for (const [id, data] of ctx.storage.entries('review/')) {
      if (typeof data === 'object' && data && 'expires' in data && Number(data.expires) <= Date.now())
        ctx.storage.delete(id)
    }
    for (const wait of open) {
      const created = Date.parse(wait.createdAt)
      const expires = created + approvalWindow
      if (wait.node === review && created >= enabledAt && expires > Date.now())
        ctx.storage.set(key(wait.runId, wait.callIndex), { id: wait.waitId, expires })
    }
  }
  function remember() {
    // Losing the index blocks submission. Do not bypass it on a storage or lifecycle error.
    void indexReviews().catch(() => {})
  }
  ctx.on('flowx/host-ready', remember)
  ctx.apps.register({
    id: app,
    name: '飞书',
    category: '协作办公',
    view: 'feishu-desktop',
    icon: new URL('./icon.svg', import.meta.url),
    description: '使用本机飞书窗口读取数据、编辑文档、填写汇报。由飞书管理登录。',
    async local() {
      if (!(await probe()).installed) throw new Error('请先安装 Mac 版飞书。')
      if (!ctx.storage.get('desktopEnabled')) ctx.storage.set('desktopEnabled', Date.now())
    },
    localDetails: () => probe(),
    onReset() {
      bridge.stop()
      ctx.storage.delete('desktopEnabled')
      for (const [id] of ctx.storage.entries('review/')) ctx.storage.delete(id)
    },
  })
  function add<I, O>(definition: NodeDefinition<I, O>) {
    ctx.nodes.register({
      ...definition,
      title: '飞书 · ' + definition.title,
      ...(definition.requiresApp && {
        checkConfig: () => (ctx.storage.get('desktopEnabled') ? undefined : '请在 Apps 连接飞书桌面端。'),
      }),
    })
  }
  function check() {
    if (!ctx.storage.get('desktopEnabled')) throw new Error('请在 Apps 连接飞书桌面端。')
  }
  function native<I extends object, O>(
    action: Operation,
    title: string,
    description: string,
    help: string,
    input: NodeDefinition<I, O>['input'],
    output: NodeDefinition<I, O>['output'],
    prepare: (data: I) => object = (data) => data,
  ) {
    add<I, O>({
      name: 'feishu.' + action,
      title,
      description,
      help,
      input,
      output,
      requiresApp: app,
      effect: ['reportFill', 'docOpen', 'docEdit', 'copyIn'].includes(action) ? 'external' : 'idempotent',
      async execute(data, exec) {
        check()
        return output.parse(await bridge.call(action, prepare(data), exec.signal))
      },
    })
  }
  const text = z.string().max(200000)
  const short = z.string().trim().min(1).max(300)
  const value = z.string().max(10000)
  const label = short.describe('栏目名')
  const field = z.strictObject({ label, value: value.describe('文本') })
  const fields = z.array(field).min(1).max(30).describe('栏目列表，按 label 和 value 配对')
  const rule = field.extend({
    maxItems: z.number().int().min(1).optional().describe('最多几项'),
    maxLength: z.number().int().min(1).optional().describe('最多字数'),
    empty: value.optional().describe('空值替代文本'),
    numbered: z.boolean().optional().describe('按行编号'),
  })
  const content = { fields, text: z.string().describe('预览') }
  const source = z
    .enum(['desktop', 'chrome', 'safari'])
    .default('desktop')
    .meta({
      title: '读取位置',
      enumLabels: { desktop: '飞书桌面端', chrome: 'Chrome 当前飞书网页', safari: 'Safari 当前飞书网页' },
    })
  const visible = z.object({
    title: z.string(),
    text,
    items: z.array(z.string()),
    count: z.number(),
    scope: z.literal('visible'),
  })
  const range = '只返回目标窗口中辅助功能可访问的内容。虚拟滚动、未加载的段落和图片可能缺失。'
  const template = short.describe('填写页显示的汇报模板名称')
  const target = { source, template }
  const report = z.strictObject({ ...target, fields })
  const reportResult = z.object({
    ...target,
    fields,
    context: z.array(z.string()).describe('页面上的核对信息'),
    fingerprint: z.string().min(1),
  })
  const reportHelp =
    '先在飞书工作台进入「汇报 → 写汇报」，打开模板。需匹配模板名、全部文本栏目和唯一提交按钮。栏目名可省略括号内的说明。'
  const doc = z.string().trim().min(1).max(4096).describe('文档或知识库链接')
  const docTarget = { source, document: doc }
  add({
    name: 'feishu.status',
    title: '检测客户端',
    description: '检查安装、运行和辅助功能权限。',
    help: '检测不读取账号，不会打开飞书。运行状态不能说明当前登录身份。',
    effect: 'idempotent',
    input: z.strictObject({}),
    output: status,
    execute: (_, exec) => probe(exec.signal),
  })
  native(
    'selection',
    '读取选区',
    '读取飞书窗口中选中的文字。',
    range,
    z.strictObject({ source }),
    z.object({ text, title: z.string() }),
  )
  native(
    'visible',
    '读取页面',
    '按页面标题或正文标记读取可见数据。',
    range + ' 打开日历、任务、汇报或其他页面，输入能定位该页的短语。可选关键词逐行筛选。',
    z.strictObject({
      source,
      marker: short.describe('页面标记'),
      keyword: short.optional().describe('仅保留包含关键词的行'),
    }),
    visible,
  )
  native(
    'copyIn',
    '等我复制',
    '等待在飞书桌面端新复制的纯文本。',
    '运行后 120 秒内切到飞书并复制选区。只读取飞书在前台时发生的下一次复制，忽略启动前的内容。无需辅助功能权限。',
    z.strictObject({}),
    z.object({ text }),
  )
  add({
    name: 'feishu.table',
    title: '解析表格',
    description: '将带表头的表格转为可迭代记录。',
    help: '支持从电子表格、多维表格或汇报复制的制表符文本，也可选择 CSV。保留引号内的换行。',
    effect: 'pure',
    input: z.strictObject({
      text: text.describe('带表头的文本'),
      delimiter: z.enum(['tsv', 'csv']).default('tsv').describe('分隔格式'),
    }),
    output: z.object({
      header: z.array(z.string()),
      items: z.array(z.record(z.string(), z.string())),
      count: z.number(),
    }),
    execute: (input) => table(input.text, input.delimiter === 'csv' ? ',' : '\t'),
  })
  const lines = z.object({ items: z.array(z.string()), count: z.number(), text })
  add({
    name: 'feishu.column',
    title: '按条件提取列',
    description: '筛选记录，再把指定列合成多行文字。',
    help: '输入「解析表格」的 items。筛选列和值要一起填写，按文本完全相等匹配。可将结果传给「添加栏目」。',
    effect: 'pure',
    input: z.strictObject({
      items: z.array(z.record(z.string(), z.string())).max(2000).describe('表格记录'),
      column: short.describe('提取列名'),
      where: short.optional().describe('筛选列'),
      equals: text.optional().describe('筛选值'),
      distinct: z.boolean().default(false).describe('去重'),
    }),
    output: lines,
    execute: column,
  })
  add({
    name: 'feishu.extract',
    title: '提取段落',
    description: '提取两个标题之间的文本。',
    help: '标题按整行匹配，可指定第几次出现。省略结束标题则取到末尾，指定标题不存在时停止。',
    effect: 'pure',
    input: z.strictObject({
      text,
      start: short.describe('起始标题'),
      end: short.optional().describe('结束标题'),
      occurrence: z.number().int().min(1).default(1).describe('第几个起始标题'),
    }),
    output: lines,
    execute: extract,
  })
  add({
    name: 'feishu.history',
    title: '提取三栏周报',
    description: '按人员提取三栏汇报表，汇总下周计划。',
    help: '传入人员、本周重点事项、下周重点事项、需支持事项四列的制表符文本，可含表头说明。其他公司表头可用「解析表格」。',
    effect: 'pure',
    input: z.strictObject({ text, person: short.optional().describe('人员全名') }),
    output: z.object({
      items: z.array(z.object({ person: z.string(), current: z.string(), next: z.string(), support: z.string() })),
      count: z.number(),
      plans: z.string(),
    }),
    execute: (input) => history(input.text, input.person),
  })
  add({
    name: 'feishu.week',
    title: '周报周期',
    description: '按北京时间计算周一到周日。',
    help: '基准日期留空使用当天。跨周补录可指定日期。',
    effect: 'idempotent',
    input: z.strictObject({
      anchor: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('基准日期 YYYY-MM-DD'),
      week: z
        .enum(['current', 'previous', 'next'])
        .default('current')
        .meta({ title: '周期', enumLabels: { current: '本周', previous: '上周', next: '下周' } }),
    }),
    output: z.object({ start: z.string(), end: z.string(), next: z.string(), label: z.string() }),
    execute: (data) => period(data.anchor, data.week === 'previous' ? -1 : data.week === 'next' ? 1 : 0),
  })
  add({
    name: 'feishu.weekly',
    title: '三栏周报',
    description: '整理本周、下周和需支持事项。',
    help: '每行一项。本周和下周各至多三项，支持事项至多两项，留空填暂无。其他规则用「编排汇报」。',
    effect: 'pure',
    input: z.strictObject({
      current: value.describe('本周重点事项'),
      next: value.describe('下周重点事项'),
      support: value.default('').describe('需支持事项'),
    }),
    output: z.object({ current: z.string(), next: z.string(), support: z.string(), ...content }),
    execute: weekly,
  })
  add({
    name: 'feishu.section',
    title: '添加栏目',
    description: '向已有栏目列表追加一栏，可限制条数和字数。',
    help: '首个节点可省略 fields，后续节点接上一步的 fields。空内容可配置默认文字。',
    effect: 'pure',
    input: rule.extend({ fields: fields.optional() }),
    output: z.object(content),
    execute: ({ fields: existing, ...item }) => compose([...(existing || []), item]),
  })
  add({
    name: 'feishu.compose',
    title: '编排汇报',
    description: '按自定义模板校验栏目并生成预览。',
    help: 'rules 为数组，每项含 label 和 value。可加 maxItems、maxLength、numbered、empty。输出 fields 可直接交给填写或核对节点。',
    effect: 'pure',
    input: z.strictObject({ rules: z.array(rule).min(1).max(30).describe('栏目规则') }),
    output: z.object(content),
    execute: (input) => compose(input.rules),
  })
  native(
    'reportRead',
    '读取汇报草稿',
    '读取填写页的栏目和当前内容。',
    reportHelp,
    z.strictObject(target),
    reportResult,
  )
  native(
    'reportFill',
    '填写汇报',
    '按名称填写空白文本栏目，不覆盖已有草稿。',
    reportHelp + ' 飞书会自动保存。部分写入失败时先检查草稿。',
    report,
    reportResult,
    (data) => ({ ...data, fields: checkFields(data.fields) }),
  )
  add({
    name: review,
    title: '确认汇报',
    description: '核对填写页实际内容，等待你在 Flowx 确认。',
    help: reportHelp + ' 在下一个步骤直接连接「提交汇报」。确认有效期十分钟。',
    effect: 'external',
    requiresApp: app,
    input: report,
    output: z.boolean(),
    async execute(data, exec) {
      check()
      checkFields(data.fields)
      const actual = reportResult.parse(await bridge.call('reportReview', data, exec.signal))
      queueMicrotask(remember)
      return exec.suspend({
        question: '核对模板、汇报对象、周期和全部内容。true 提交，false 取消。提交后本人无法撤回。',
        ...actual,
      })
    },
  })
  add({
    name: 'feishu.reportSubmit',
    title: '提交汇报',
    description: '仅承接刚确认的汇报，重新核验后点击一次。',
    help: '必须紧跟「确认汇报」。拒绝时跳过。只返回点击状态，不代表服务端已受理。请在飞书里核实提交记录。',
    effect: 'external',
    requiresApp: app,
    input: z.strictObject({}),
    output: z.object({ state: z.enum(['cancelled', 'clicked']) }),
    async execute(_, exec: NodeExecutionContext) {
      const id = key(exec.runId, exec.callIndex - 1)
      const record = ctx.storage.get(id) as { id: string } | undefined
      const wait = record && (await ctx.workflows.getWait(record.id))
      if (
        !wait ||
        wait.runId !== exec.runId ||
        wait.callIndex !== exec.callIndex - 1 ||
        wait.node !== review ||
        wait.status !== 'resolved' ||
        typeof wait.resolvedPayload !== 'boolean'
      )
        throw new Error('须紧接本次运行的「确认汇报」节点。')
      ctx.storage.delete(id)
      if (!wait.resolvedPayload) return { state: 'cancelled' as const }
      const age = Date.now() - Date.parse(wait.createdAt)
      if (!Number.isFinite(age) || age < 0 || age > approvalWindow || exec.attempt !== 1) {
        throw new Error('确认已失效或曾尝试提交。请先查看飞书提交记录，再重新核对。')
      }
      check()
      const approved = reportResult.parse(wait.payload)
      const result = await bridge.call('reportSubmit', approved, exec.signal)
      if (!z.object({ state: z.literal('clicked') }).safeParse(result).success) {
        throw Object.assign(new Error('提交状态未知，请先核实飞书记录。'), { kind: 'uncertain' })
      }
      return { state: 'clicked' as const }
    },
  })
  native(
    'docOpen',
    '打开文档',
    '用本机飞书打开文档或知识库链接。',
    '通过官方 AppLink 请求打开。浏览器可能要求确认，待飞书页面加载后再继续。',
    z.strictObject({ document: doc }),
    z.object({ state: z.literal('requested') }),
    (data) => ({ document: documentLink(data.document) }),
  )
  native(
    'docRead',
    '读取文档',
    '校对链接后读取当前文档页面。',
    range,
    z.strictObject(docTarget),
    visible,
    (data) => ({ ...data, document: documentLink(data.document) }),
  )
  native(
    'docEdit',
    '编辑选区',
    '核对链接和选中原文，替换或在选区前后插入纯文本。',
    '先在飞书文档中选中唯一的原文。只操作能够回读的可编辑文本控件，无法核实时停止。请核实文档的保存状态。',
    z.strictObject({
      ...docTarget,
      expected: value.min(1).describe('选中的原文'),
      text: value.min(1).describe('新文字'),
      mode: z
        .enum(['replace', 'before', 'after'])
        .default('replace')
        .meta({ title: '方式', enumLabels: { replace: '替换', before: '前插', after: '后插' } }),
    }),
    z.object({ state: z.literal('edited') }),
    (data) => ({ ...data, document: documentLink(data.document) }),
  )
}
