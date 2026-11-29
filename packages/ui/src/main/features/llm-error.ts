/**
 * 把大模型调用失败归类成可操作的原因。
 *
 * 界面只需要知道「余额不足 / 密钥无效 / 限流 / 服务商不可用 / 网络失败」，
 * 原始错误（HTTP 状态、SDK 文案、undici cause）保留在 detail 里供排查。
 */

export type LlmErrorCode =
  | 'INSUFFICIENT_BALANCE'
  | 'AUTH_FAILED'
  | 'RATE_LIMITED'
  | 'SERVER_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_LLM_ERROR'

export interface LlmErrorDescription {
  code: LlmErrorCode
  detail: string
}

export function classifyLlmError(error: unknown): LlmErrorDescription {
  const source = (error ?? {}) as {
    status?: unknown
    code?: unknown
    message?: unknown
    cause?: { code?: unknown; message?: unknown }
    error?: { code?: unknown; message?: unknown }
  }
  const status = Number(source.status)
  const providerCode = String(source.code ?? source.cause?.code ?? source.error?.code ?? '')
  const detail = [source.message, source.cause?.message, source.error?.message]
    .filter((item) => typeof item === 'string' && item)
    .map(String)
    .join(' | ')

  if (
    status === 402 ||
    /insufficient|quota|balance|billing|payment|arrear|余额|额度|欠费/i.test(detail)
  ) {
    return { code: 'INSUFFICIENT_BALANCE', detail }
  }
  if (
    status === 401 ||
    status === 403 ||
    /unauthorized|forbidden|invalid api key|authentication|permission/i.test(detail)
  ) {
    return { code: 'AUTH_FAILED', detail }
  }
  if (status === 429 || /rate limit|too many requests/i.test(detail)) {
    return { code: 'RATE_LIMITED', detail }
  }
  if (
    (Number.isFinite(status) && status >= 500) ||
    /server error|service unavailable|bad gateway|upstream|overloaded|internal error/i.test(detail)
  ) {
    return { code: 'SERVER_UNAVAILABLE', detail }
  }
  if (
    ['ENOTFOUND', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNRESET', 'UND_ERR_CONNECT_TIMEOUT'].includes(
      providerCode
    ) ||
    /fetch failed|network|socket hang up|getaddrinfo|timeout/i.test(detail)
  ) {
    return { code: 'NETWORK_ERROR', detail }
  }
  return { code: 'UNKNOWN_LLM_ERROR', detail }
}
