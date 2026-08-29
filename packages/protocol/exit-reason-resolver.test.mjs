import { describe, it, expect } from 'vitest'
import { resolveExitReason } from './exit-reasons.mjs'

const base = { taskId: 't1', exitCode: 1, wasStoppedByUser: false, report: null }

describe('用户主动停止优先于一切', () => {
  // 被强杀的任务没有机会上报；若让上报或退出码来决定，它会落到「未上报崩溃」
  // （可重启），表现为「点了停止，任务却自己又起来了」
  it('打了停止意图标记就是 USER_STOPPED，且不可重启', () => {
    const r = resolveExitReason({ ...base, wasStoppedByUser: true })
    expect(r.code).toBe('USER_STOPPED')
    expect(r.restartable).toBe(false)
    expect(r.source).toBe('synthesized')
  })

  it('即使任务上报了别的原因，停止意图仍然优先', () => {
    const r = resolveExitReason({
      ...base,
      wasStoppedByUser: true,
      report: { code: 'ERR_INTERNET_DISCONNECTED' }
    })
    expect(r.code).toBe('USER_STOPPED')
    expect(r.restartable).toBe(false)
  })

  it('即使退出码是已知的终态码，停止意图仍然优先', () => {
    const r = resolveExitReason({ ...base, wasStoppedByUser: true, exitCode: 82 })
    expect(r.code).toBe('USER_STOPPED')
  })
})

describe('任务上报', () => {
  it('已登记的原因按注册表判定', () => {
    const r = resolveExitReason({ ...base, report: { code: 'LOGIN_STATUS_INVALID' } })
    expect(r.code).toBe('LOGIN_STATUS_INVALID')
    expect(r.restartable).toBe(false)
    expect(r.source).toBe('reported')
    expect(r.message).toContain('登录')
  })

  it('未登记的原因一律视为可重启', () => {
    const r = resolveExitReason({ ...base, report: { code: 'SOMETHING_NEW' } })
    expect(r.code).toBe('SOMETHING_NEW')
    expect(r.restartable).toBe(true)
  })

  it('结构化上下文原样带出', () => {
    const detail = { step: 'open-chat', jobIndex: 37 }
    const r = resolveExitReason({ ...base, report: { code: 'SOMETHING_NEW', detail } })
    expect(r.detail).toEqual(detail)
  })

  it('上报自带说明时用它，否则回落到注册表的说明', () => {
    expect(
      resolveExitReason({ ...base, report: { code: 'LOGIN_STATUS_INVALID', message: '自定义' } })
        .message
    ).toBe('自定义')
    expect(
      resolveExitReason({ ...base, report: { code: 'LOGIN_STATUS_INVALID' } }).message
    ).toBe(EXPECTED_LOGIN_MESSAGE)
  })

  it('空 code 的上报视为没有上报', () => {
    const r = resolveExitReason({ ...base, report: { code: '' } })
    expect(r.code).toBe('UNREPORTED_CRASH')
  })
})

const EXPECTED_LOGIN_MESSAGE = '登录状态无效，请重新登录 BOSS 直聘'

describe('兼容期：旧数字退出码', () => {
  it.each([
    [0, 'NORMAL', false],
    [81, 'COOKIE_INVALID', true],
    [82, 'LOGIN_STATUS_INVALID', false],
    [83, 'ERR_INTERNET_DISCONNECTED', true],
    [84, 'ACCESS_IS_DENIED', true],
    [85, 'PUPPETEER_IS_NOT_EXECUTABLE', false],
    [86, 'LLM_UNAVAILABLE', false]
  ])('未上报但以 %i 退出 → %s（可重启=%s）', (exitCode, code, restartable) => {
    const r = resolveExitReason({ ...base, exitCode })
    expect(r.code).toBe(code)
    expect(r.restartable).toBe(restartable)
    expect(r.source).toBe('legacy-exit-code')
  })
})

describe('兜底：没上报、也不是已知数字码', () => {
  it('判为未上报的崩溃且可重启', () => {
    const r = resolveExitReason({ ...base, exitCode: 1 })
    expect(r.code).toBe('UNREPORTED_CRASH')
    expect(r.restartable).toBe(true)
    expect(r.source).toBe('synthesized')
  })

  it('把退出码放进上下文，便于事后追查', () => {
    expect(resolveExitReason({ ...base, exitCode: 137 }).detail).toEqual({ exitCode: 137 })
  })

  it('被信号杀死（退出码为 null）同样兜住', () => {
    const r = resolveExitReason({ ...base, exitCode: null })
    expect(r.code).toBe('UNREPORTED_CRASH')
    expect(r.restartable).toBe(true)
  })
})
