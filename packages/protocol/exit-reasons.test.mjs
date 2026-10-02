import { describe, it, expect } from 'vitest'
import {
  EXIT_REASON,
  isRestartable,
  resolveExitReason
} from './exit-reasons.mjs'

// 守护进程合成的原因：任务不会主动上报它们
const SYNTHESIZED = ['UNREPORTED_CRASH', 'USER_STOPPED', 'USER_REFUSED_CONTINUE', 'TASK_UNRESPONSIVE']

describe('注册表取值', () => {
  it('注册表 = 任务产生的原因（7 项）+ 守护进程合成的原因（4 项）', () => {
    expect(Object.keys(EXIT_REASON).sort()).toEqual(
      [
        'NORMAL',
        'COOKIE_INVALID',
        'LOGIN_STATUS_INVALID',
        'ERR_INTERNET_DISCONNECTED',
        'ACCESS_IS_DENIED',
        'BROWSER_NOT_FOUND',
        'LLM_UNAVAILABLE',
        ...SYNTHESIZED
      ].sort()
    )
  })

  it('TASK_UNRESPONSIVE 判定为可重启——失能多半是暂时故障，由熔断兜住反复失能', () => {
    expect(EXIT_REASON.TASK_UNRESPONSIVE.restartable).toBe(true)
  })

  it('每条都自带 code / restartable / message，没有 legacyExitCode 字段', () => {
    for (const [key, reason] of Object.entries(EXIT_REASON)) {
      expect(reason.code).toBe(key)
      expect(typeof reason.restartable).toBe('boolean')
      expect(reason.message.length).toBeGreaterThan(0)
      expect('legacyExitCode' in reason).toBe(false)
    }
  })
})

describe('isRestartable 判定', () => {
  it('未登记的 code 判定为可重启（包括空串 / undefined）', () => {
    expect(isRestartable('WHATEVER_NEW')).toBe(true)
    expect(isRestartable('')).toBe(true)
    expect(isRestartable(undefined)).toBe(true)
  })

  it('终态原因不可重启', () => {
    expect(isRestartable('NORMAL')).toBe(false)
    expect(isRestartable('LOGIN_STATUS_INVALID')).toBe(false)
    expect(isRestartable('BROWSER_NOT_FOUND')).toBe(false)
    expect(isRestartable('LLM_UNAVAILABLE')).toBe(false)
  })

  it('可重启原因', () => {
    expect(isRestartable('COOKIE_INVALID')).toBe(true)
    expect(isRestartable('ERR_INTERNET_DISCONNECTED')).toBe(true)
    expect(isRestartable('ACCESS_IS_DENIED')).toBe(true)
  })

  // 守护进程合成原因的 restartable 在这层独立于合成行为
  it('UNREPORTED_CRASH（合成）可重启——崩溃是暂时故障', () => {
    expect(isRestartable('UNREPORTED_CRASH')).toBe(true)
  })

  it('USER_STOPPED（合成）不可重启——用户明确意图', () => {
    expect(isRestartable('USER_STOPPED')).toBe(false)
  })
})

describe('熔断相关 — USER_REFUSED_CONTINUE', () => {
  it('restartable === false — 熔断后拒绝继续不会再自动拉起来', () => {
    expect(isRestartable('USER_REFUSED_CONTINUE')).toBe(false)
  })

  it('resolveExitReason 不会自然产出它——它是熔断状态机的结论', () => {
    // resolveExitReason 的四条路：用户停止 > 任务上报 > 旧数字码 > 崩溃兜底
    // 没有一条会走到 USER_REFUSED_CONTINUE；它只能由熔断状态机显式调用写入
    expect(resolveExitReason({ taskId: 't', exitCode: null, wasStoppedByUser: false, report: null }).code).not.toBe('USER_REFUSED_CONTINUE')
  })
})

describe('包的形态约束', () => {
  it('注册表被冻结，运行期不可篡改', () => {
    expect(Object.isFrozen(EXIT_REASON)).toBe(true)
    expect(Object.isFrozen(EXIT_REASON.NORMAL)).toBe(true)
  })
})
