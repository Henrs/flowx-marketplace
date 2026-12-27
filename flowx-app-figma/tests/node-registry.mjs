// 只记录主插件注册的节点，避免单元用例依赖工作台进程。
export function createNodeRegistry() {
  const field = { trim: () => field, min: () => field, optional: () => field, describe: () => field }
  const z = { object: value => value, string: () => field, number: () => field, array: () => field }
  const definitions = []
  return { z, definitions, register(node) { definitions.push(node) } }
}
