import { describe, it, expect } from 'vitest'
import { resolveMainLoopTerminalReason } from './main-loop-error'

describe('resolveMainLoopTerminalReason', () => {
  it('额度用尽 → DAILY_QUOTA_EXHAUSTED', () => {
    expect(
      resolveMainLoopTerminalReason('Error: STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT')
    ).toBe('DAILY_QUOTA_EXHAUSTED')
  })

  it('其它错误不处理', () => {
    expect(resolveMainLoopTerminalReason('LOGIN_STATUS_INVALID')).toBeNull()
    expect(resolveMainLoopTerminalReason('')).toBeNull()
    expect(resolveMainLoopTerminalReason('STARTUP_CHAT_ERROR_WITH_UNKNOWN_ERROR')).toBeNull()
  })
})
