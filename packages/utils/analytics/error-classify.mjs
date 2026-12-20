/**
 * 把异常归类为有限错误码，避免事件里出现原始错误文本/堆栈。
 */
export function classifyError(err) {
  const message =
    err instanceof Error ? err.message : typeof err === 'string' ? err : String(err ?? '')
  const code = typeof err === 'object' && err && 'code' in err ? String(err.code) : ''
  const status = typeof err === 'object' && err && 'status' in err ? Number(err.status) : 0
  const text = `${code} ${message}`.toLowerCase()
  if (!text.trim()) return 'unknown'
  if (/timeout|etimedout|aborted|timed out/.test(text)) return 'timeout'
  if (/network|econn|enotfound|eai_again|fetch failed|socket|offline/.test(text)) return 'network'
  if (/llm_config|no usable llm|no enabled model|cannot find a usable model/.test(text)) {
    return 'llm_config'
  }
  if (/rate.?limit|too many requests|\b429\b/.test(text)) return 'llm_request'
  if (/unauthorized|forbidden|auth|invalid api key|\b401\b|\b403\b/.test(text)) return 'auth'
  if (/llm|openai|completion|model|compatible/.test(text)) return 'llm_request'
  if (/browser|launch|chromium|playwright|executable/.test(text)) return 'browser_launch'
  if (/ffi|native|better-sqlite|sqlite/.test(text)) return 'ffi'
  if (status >= 500) return 'network'
  return 'unknown'
}

export const NODE_ERROR_SOURCES = Object.freeze(['main', 'daemon', 'worker', 'mcp'])
