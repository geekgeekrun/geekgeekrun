/**
 * 临时验证探针：把关键事件按 JSONL 追加到 `<运行时目录>/log/verify-trace.jsonl`。
 *
 * 只在环境变量 `GGR_VERIFY_TRACE=1` 时生效；默认关闭，且任何异常都不得影响主流程。
 * 用途是对 OpenSpec 变更的手工验收留痕（AI 评估预检/开始、worker 缓存命中、
 * 计薪类型门槛、Prompt 工具链的打开/应用/取消等），验收结束后删除。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const MAX_TRACE_BYTES = 8 * 1024 * 1024

export function isVerifyTraceEnabled() {
  return process.env.GGR_VERIFY_TRACE === '1'
}

export function verifyTrace(event, data = {}) {
  if (!isVerifyTraceEnabled()) return
  try {
    const home =
      process.env.GEEKGEEKRUN_HOME?.trim() || path.join(os.homedir(), '.geekgeekrun')
    const dir = path.join(home, 'log')
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'verify-trace.jsonl')
    try {
      if (fs.statSync(file).size > MAX_TRACE_BYTES) return
    } catch {
      // 文件还不存在
    }
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      pid: process.pid,
      event,
      ...data
    })
    fs.appendFileSync(file, line + '\n')
  } catch {
    // 探针失败不影响主流程
  }
}
