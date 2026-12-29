import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { makeTempDir } from '../../flowx/tests/helpers.ts'
import { column, compose, extract, documentLink, history, period, table, weekly } from '../src/content.ts'

test('three fields preserve distinct items, decimal points and the no-support default', () => {
  const input = { current: '1. 发布版本\n2、改进界面', next: '2.5 版本验收', support: '' }
  assert.deepEqual(
    weekly(input).fields.map((x) => x.value),
    ['1. 发布版本\n2. 改进界面', '2.5 版本验收', '暂无'],
  )
  assert.throws(() => weekly({ ...input, current: 'a\nb\nc\nd' }), /最多 3/)
  assert.throws(() => weekly({ ...input, support: 'a\nb\nc' }), /最多 2/)
  assert.throws(() => weekly({ ...input, next: ' ' }), /填写/)
})

test('arbitrary reports support different order, lengths, optional sections and heading uniqueness', () => {
  assert.deepEqual(
    compose([
      { label: '风险', value: '', empty: '无' },
      { label: '计划', value: 'a\nb\nc\nd', numbered: true, maxItems: 4 },
      { label: '事由', value: '补充' },
      { label: '审核人', value: '甲' },
    ]).fields.map((x) => x.value),
    ['无', '1. a\n2. b\n3. c\n4. d', '补充', '甲'],
  )
  assert.throws(() => compose([{ label: '摘要', value: '一二三', maxLength: 2 }]), /超出/)
  assert.throws(
    () =>
      compose([
        { label: '摘要', value: '1' },
        { label: '摘 要', value: '2' },
      ]),
    /重复/,
  )
  assert.throws(() => compose([{ label: '风险', value: 'a\nb', maxItems: 1 }]), /最多/)
})

test('tabular input respects pasted cells, quotes, date boundaries and personal filters', () => {
  const text =
    '人员\t下周重点事项（说明）\t本周重点事项\t需支持事项：说明\r\n甲\t"改进\n复测"\t上线\t暂无\n乙\t交付\t验证\t无'
  assert.equal(history(text, '甲').plans, '改进\n复测')
  assert.equal(history(text).count, 2)
  assert.equal(table('姓名,计划\n乙,"a,""b"""', ',').items[0].计划, 'a,"b"')
  assert.throws(() => table('x\tx\na\tb'))
  assert.throws(() => table('__proto__\tx'))
  assert.throws(() => table('列\t列2\n1'))
  assert.throws(() => table('列\n"abc'))
  assert.equal(period('2026-12-31', 0).next, '2027-01-04')
  assert.throws(() => period('2026-02-29', 0))
})

test('document links must resolve to a Feishu resource', () => {
  assert.equal(documentLink('https://team.feishu.cn/wiki/ABC?from=link#title'), 'https://team.feishu.cn/wiki/ABC')
  for (const bad of [
    'https://team.feishu.cn.bad.test/docx/X',
    'https://team.feishu.cn/chat/A',
    'http://feishu.cn/wiki/Ab',
    'https://a:b@team.feishu.cn/docx/X',
    'lark://applink/client/web_url/open',
    'https://team.feishu.cn/docx/A%2FB',
  ]) {
    assert.throws(() => documentLink(bad))
  }
})

test('Swift matches only complete report editors and invalidates approval on context changes', () => {
  const dir = makeTempDir()
  const file = join(dir, 'fixture.swift')
  const helper = readFileSync(new URL('../src/desktop.swift', import.meta.url), 'utf8')
  const fixtures = readFileSync(new URL('forms.swift', import.meta.url), 'utf8')
  writeFileSync(file, helper + '\n' + fixtures)
  execFileSync('/usr/bin/swift', ['-D', 'FIXTURES', file], { timeout: 60000 })
})

test('make multiple sections from one data source, preserving order', () => {
  const rows = table('事项\t状态\n交付\t完成\n联调\t待办\n交付\t完成')
  const input = { items: rows.items, column: '事项', where: '状态', equals: '完成', distinct: true }
  assert.deepEqual(column(input), { items: ['交付'], count: 1, text: '交付' })
  assert.throws(() => column({ ...input, column: '主题' }))
  assert.throws(() => column({ ...input, equals: undefined }))
  const doc = { text: '重点\nA\n结束\n重点\nB\nC\n结束', start: '重点', end: '结束', occurrence: 2 }
  assert.equal(extract(doc).text, 'B\nC')
  assert.throws(() => extract({ ...doc, end: '未找到' }))
})
