import { strict as assert } from 'node:assert'
import test from 'node:test'
import { registerNodes } from '../nodes.mjs'
import { createNodeRegistry } from './node-registry.mjs'

test('工作流调用共享服务，只返回路径、统计和提示', async () => {
  const nodes = createNodeRegistry()
  const signal = new AbortController().signal
  const input = { url: 'https://www.figma.com/design/Demo?node-id=1-2' }
  const summary = { directory:'board',batchId:'batch',batchPath:'batch.json',mode: 'plugin', layers: 4, texts: 1, icons: 2, images: 0, warnings: [],
    framePath: 'frame.json', resourcesPath: 'resources.json' }
  registerNodes(nodes, {
    async exportSelection(data, cancellation) {
      assert.equal(cancellation, signal)
      assert.deepEqual(data, input)
      return { ...summary, document: {} }
    },
  })
  const node = nodes.definitions.find(item => item.name === 'figma.export')
  assert.ok(node)
  assert.equal(node.name, 'figma.export')
  assert.equal(node.effect, 'external')
  assert.deepEqual(await node.execute(input, { signal }), summary)
})
test('从需求只提交一个批次，保持顺序并返回部分失败，停止后不提交', async () => {
  const nodes = createNodeRegistry()
  const controller=new AbortController()
  let submitted=0
  registerNodes(nodes, {
    requirements:async()=>({urls:['first','second','last'],skipped:1}),
    async exportBatch(input,signal){
      submitted++
      assert.equal(signal,controller.signal)
      assert.deepEqual(input.formats,['png','svg','assets'])
      assert.deepEqual(input.rows.map(row=>row.url),['first','second','last'])
      assert.deepEqual(input.rows[1],{url:'second',parts:['svg/4:0'],mode:'plugin'})
      return {id:'batch',path:'batch.json',rows:[{item:{directory:'first'}},{position:2,code:'ACCESS'},{item:{directory:'last'}}]}
    },
  })
  const node = nodes.definitions.find(item => item.name === 'figma.requirements')
  assert.ok(node)
  const output=await node.execute({formats:'png,svg,assets',parts:'{"second":["svg/4:0"]}'},{signal:controller.signal})
  await assert.rejects(node.execute({parts:'{"other":[]}'},{signal:controller.signal}),/素材范围/)
  assert.equal(output.batchPath,'batch.json')
  assert.equal(output.items.length,2)
  assert.equal(output.skipped,1)
  assert.deepEqual(output.failures,[{position:2,code:'ACCESS'}])
  controller.abort()
  await assert.rejects(node.execute({},{signal:controller.signal}),{name:'AbortError'})
  assert.equal(submitted,1)
})
