import childProcess from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('./desktop.swift', import.meta.url))
const uncertain = '飞书可能已执行操作。请先在客户端核实，切勿直接重试。'

function issue(message: string, unknown = false) {
  return Object.assign(new Error(message), {
    code: unknown ? 'FEISHU_UNCERTAIN' : 'FEISHU_DESKTOP',
    kind: unknown ? 'uncertain' : 'permanent',
  })
}

export type Operation =
  | 'status'
  | 'visible'
  | 'selection'
  | 'copyIn'
  | 'docRead'
  | 'docEdit'
  | 'docOpen'
  | 'reportRead'
  | 'reportFill'
  | 'reportReview'
  | 'reportSubmit'

export function desktop() {
  let busy = false
  let lifetime = new AbortController()
  function stop() {
    lifetime.abort()
    lifetime = new AbortController()
  }
  async function call(action: Operation, input: object, signal?: AbortSignal): Promise<unknown> {
    const cancel = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
    cancel.throwIfAborted()
    const write = ['reportSubmit', 'reportFill', 'docEdit'].includes(action)
    const exclusive = action !== 'status'
    if (exclusive && busy) throw issue('另一项操作正在使用飞书，请稍后再试。')
    if (exclusive) busy = true
    try {
      return await new Promise((resolve, reject) => {
        const child = childProcess.execFile(
          '/usr/bin/swift',
          [script],
          {
            signal: cancel,
            timeout: action === 'copyIn' ? 150000 : 45000,
            maxBuffer: 2 * 1024 * 1024,
          },
          (error, stdout) => {
            if (cancel.aborted) return reject(cancel.reason)
            // Keep document contents out of argv, diagnostics and crash messages.
            if (error)
              return reject(
                issue(
                  write ? uncertain : '无法运行辅助程序。请确认已安装 Xcode 命令行工具，或检查操作是否超时。',
                  write,
                ),
              )
            try {
              const reply = JSON.parse(stdout)
              if (typeof reply.error === 'string') reject(issue(reply.error, reply.uncertain === true))
              else if (reply.result && typeof reply.result === 'object') resolve(reply.result)
              else throw new Error()
            } catch {
              reject(issue(write ? uncertain : '无法识别飞书辅助程序的结果。', write))
            }
          },
        )
        child.stdin?.on('error', () => {}).end(JSON.stringify({ ...input, action }))
      })
    } finally {
      if (exclusive) busy = false
    }
  }
  return { stop, call }
}
