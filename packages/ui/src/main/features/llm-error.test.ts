import { describe, it, expect } from 'vitest'
import { classifyLlmError } from './llm-error'

describe('classifyLlmError', () => {
  it('余额不足：402 或余额/额度文案', () => {
    expect(classifyLlmError({ status: 402, message: 'Payment Required' }).code).toBe(
      'INSUFFICIENT_BALANCE'
    )
    expect(classifyLlmError({ message: 'Insufficient balance' }).code).toBe(
      'INSUFFICIENT_BALANCE'
    )
    expect(classifyLlmError({ message: '账户余额不足' }).code).toBe('INSUFFICIENT_BALANCE')
  })

  it('鉴权失败：401/403 或 unauthorized', () => {
    expect(classifyLlmError({ status: 401, message: 'Unauthorized' }).code).toBe('AUTH_FAILED')
    expect(classifyLlmError({ status: 403 }).code).toBe('AUTH_FAILED')
  })

  it('限流：429 或 rate limit', () => {
    expect(classifyLlmError({ status: 429 }).code).toBe('RATE_LIMITED')
    expect(classifyLlmError({ message: 'Rate limit exceeded' }).code).toBe('RATE_LIMITED')
  })

  it('服务商不可用：5xx 或 service unavailable', () => {
    expect(classifyLlmError({ status: 503 }).code).toBe('SERVER_UNAVAILABLE')
    expect(classifyLlmError({ message: 'Service Unavailable' }).code).toBe(
      'SERVER_UNAVAILABLE'
    )
  })

  it('网络失败：undici/fetch 的 cause code 或 fetch failed', () => {
    expect(classifyLlmError({ message: 'fetch failed', cause: { code: 'ENOTFOUND' } }).code).toBe(
      'NETWORK_ERROR'
    )
    expect(classifyLlmError({ message: 'socket hang up' }).code).toBe('NETWORK_ERROR')
  })

  it('其他错误保持 UNKNOWN 并保留 detail', () => {
    const result = classifyLlmError({ status: 400, message: 'bad request payload' })
    expect(result.code).toBe('UNKNOWN_LLM_ERROR')
    expect(result.detail).toContain('bad request payload')
  })
})
