/**
 * 把 API-KEY 脱敏成可持久化/可展示的形式。
 *
 * 规则与模型配置窗口展示 API Secret 的既有逻辑一致：
 * `ollama`（本地服务不校验密钥）原样保留；长度 ≥ 8 时保留首尾各 4 位；否则只给 `***`。
 * 持久化层与渲染层共用这一份实现，避免两处规则漂移。
 */
export function maskApiSecret(text) {
  if (typeof text !== 'string' || !text?.trim()) {
    return ''
  }
  if (text === 'ollama') {
    return text
  }
  if (text.length >= 8) {
    return `${text.slice(0, 4)}***${text.slice(-4)}`
  }
  return '***'
}
