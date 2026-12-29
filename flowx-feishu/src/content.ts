export const labels = ['本周重点事项', '下周重点事项', '需支持事项'] as const
export type Weekly = { current: string; next: string; support: string }

export function weekly(input: Weekly) {
  function format(raw: string, index: number, max: number) {
    const lines = raw
      .split(/\r\n?|\n/)
      .map((line) =>
        line
          .trim()
          .replace(/^(?:[-*•]\s+|\d{1,2}[、)）]|\d{1,2}[.．](?!\d))\s*/, '')
          .trim(),
      )
      .filter(Boolean)
    if (lines.length > max) throw new Error(labels[index] + '最多 ' + max + ' 项，请先精简。')
    if (!lines.length) {
      if (index === 2) return '暂无'
      throw new Error('请填写' + labels[index] + '。')
    }
    return lines.map((line, i) => (lines.length > 1 ? i + 1 + '. ' + line : line)).join('\n')
  }
  const fields = {
    current: format(input.current, 0, 3),
    next: format(input.next, 1, 3),
    support: format(input.support, 2, 2),
  }
  const values = [fields.current, fields.next, fields.support]
  return {
    ...fields,
    fields: labels.map((label, i) => ({ label, value: values[i] })),
    text: labels.map((label, i) => label + '\n' + values[i]).join('\n\n'),
  }
}

const day = 86400000
const offset = 8 * 3600000
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export function period(anchor: string | undefined, shift: number) {
  const value = anchor || iso(Date.now() + offset)
  const date = Date.parse(value + 'T00:00:00Z')
  if (!Number.isFinite(date) || iso(date) !== value) throw new Error('请填写有效的 YYYY-MM-DD 日期。')
  const monday = date + (shift * 7 - ((new Date(date).getUTCDay() + 6) % 7)) * day
  const start = iso(monday),
    end = iso(monday + 6 * day)
  return { start, end, next: iso(monday + 7 * day), label: start + ' 至 ' + end }
}

// Feishu Sheets and Base can copy multiline cells as quoted TSV.
export function table(input: string, separator = '\t') {
  const text = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n+$/, '')
  const rows: string[][] = []
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === undefined) throw new Error('单元格引号没有闭合。')
      if (c !== '"') field += c
      else if (text[i + 1] === '"') {
        field += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (c === separator || c === '\n' || c === undefined) {
      row.push(field.trim())
      if (row.length > 100) throw new Error('最多读取 100 列。')
      field = ''
      closed = false
      if (c !== separator) {
        if (row.some(Boolean)) rows.push(row)
        if (rows.length > 2001) throw new Error('共支持 2000 行数据，请先缩小范围。')
        row = []
      }
    } else if (closed) throw new Error('请检查引号后的分隔符。')
    else if (!field && c === '"') quoted = true
    else field += c
  }
  const header = rows.shift()
  if (
    !header?.length ||
    header.some((x) => !x || Object.hasOwn(Object.prototype, x) || x === 'prototype') ||
    new Set(header).size !== header.length
  )
    throw new Error('请带上非空、不重复的表头。')
  return {
    header,
    items: rows.map((row, i) => {
      if (row.length !== header.length) throw new Error('第 ' + (i + 2) + ' 行列数与表头不符。')
      return Object.fromEntries(header.map((k, j) => [k, row[j]])) as Record<string, string>
    }),
    count: rows.length,
  }
}

export function history(text: string, person?: string) {
  const { header, items } = table(text)
  function key(label: string) {
    const matches = header.filter((x) => x.replace(/\s/g, '').startsWith(label))
    if (matches.length !== 1) throw new Error('请检查汇报表头中的「' + label + '」。')
    return matches[0]
  }
  const name = key('人员')
  const [current, next, support] = labels.map(key)
  const rows = items
    .filter((row) => !person || row[name] === person)
    .map((row) => ({
      person: row[name],
      current: row[current],
      next: row[next],
      support: row[support],
    }))
  return {
    items: rows,
    count: rows.length,
    plans: rows
      .map((row) => row.next)
      .filter(Boolean)
      .join('\n'),
  }
}

export function documentLink(value: string) {
  const u = URL.parse(value)
  if (
    !u ||
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:[a-z0-9-]+\.)*feishu\.cn$/.test(u.hostname) ||
    !/^\/(?:docx|wiki)\/[a-zA-Z0-9_-]+\/?$/.test(u.pathname)
  ) {
    throw new Error('请使用飞书新版文档或知识库原始 HTTPS 链接。')
  }
  return u.origin + u.pathname.replace(/\/$/, '')
}

export type Field = { label: string; value: string }
export type Rule = Field & {
  maxItems?: number
  maxLength?: number
  empty?: string
  numbered?: boolean
}

export function checkFields(fields: Field[]) {
  const seen = new Set<string>()
  for (const { label, value } of fields) {
    const key = label.replace(/\s/g, '')
    if (!key || seen.has(key)) throw new Error('栏目标题不可为空或重复。')
    if (!value.trim()) throw new Error('请填写「' + label + '」。')
    seen.add(key)
  }
  return fields
}

export function compose(rules: Rule[]) {
  const fields = rules.map((rule) => {
    const lines = rule.value
      .split(/\r\n?|\n/)
      .map((x) => x.trim())
      .filter(Boolean)
    if (rule.maxItems && lines.length > rule.maxItems)
      throw new Error('「' + rule.label + '」最多 ' + rule.maxItems + ' 项。')
    const value =
      (rule.numbered ? lines.map((line, i) => i + 1 + '. ' + line) : lines).join('\n') || rule.empty?.trim() || ''
    if (rule.maxLength && [...value].length > rule.maxLength)
      throw new Error('「' + rule.label + '」超出 ' + rule.maxLength + ' 字。')
    return { label: rule.label.trim(), value }
  })
  checkFields(fields)
  return { fields, text: fields.map((item) => item.label + '\n' + item.value).join('\n\n') }
}

// The same table can feed several report sections, one filter per node.
export function column(input: {
  items: Record<string, string>[]
  column: string
  where?: string
  equals?: string
  distinct: boolean
}) {
  if ((input.where === undefined) !== (input.equals === undefined)) throw new Error('筛选列和筛选值需要一起填写。')
  const result: string[] = []
  for (const row of input.items) {
    if (!Object.hasOwn(row, input.column) || (input.where && !Object.hasOwn(row, input.where))) {
      throw new Error('列名不匹配，请核对表头。')
    }
    if (input.where && row[input.where] !== input.equals) continue
    const item = row[input.column].trim()
    if (item) result.push(item)
  }
  const items = input.distinct ? [...new Set(result)] : result
  return { items, count: items.length, text: items.join('\n') }
}

export function extract(input: { text: string; start: string; end?: string; occurrence: number }) {
  const rows = input.text.replace(/\r\n?/g, '\n').split('\n')
  const indexes = rows.flatMap((line, i) => (line.trim() === input.start ? [i] : []))
  const start = indexes[input.occurrence - 1]
  if (start === undefined) throw new Error('没有找到指定的起始标题。')
  const end =
    input.end === undefined ? rows.length : rows.findIndex((line, i) => i > start && line.trim() === input.end)
  if (end < 0) throw new Error('没有找到结束标题，已停止提取。')
  const items = rows
    .slice(start + 1, end)
    .map((line) => line.trim())
    .filter(Boolean)
  return { items, count: items.length, text: items.join('\n') }
}
