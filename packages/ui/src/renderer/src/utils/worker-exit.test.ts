import { describe, it, expect } from 'vitest'
import { isNormalWorkerExit } from './worker-exit'

/** 口径：退出码为 0 才算正常；非 0（含 null / 没带）一律异常。有守护进程结论时以结论为准。 */
describe('isNormalWorkerExit —— 没有守护进程结论时只看退出码', () => {
  it('退出码 0 → 正常', () => {
    expect(isNormalWorkerExit({ code: 0 })).toBe(true)
  })

  it.each([1, 2, 80, 127, 130, 137, 143, 255])('退出码 %i → 异常', (code) => {
    expect(isNormalWorkerExit({ code })).toBe(false)
  })

  it('**被信号杀死（退出码 null）→ 异常**', () => {
    expect(isNormalWorkerExit({ code: null })).toBe(false)
  })

  it('**消息里压根没带退出码（undefined）→ 异常**——「没有退出码」不能当成 0', () => {
    expect(isNormalWorkerExit({})).toBe(false)
    expect(isNormalWorkerExit({ code: undefined })).toBe(false)
  })
})

describe('isNormalWorkerExit —— 有守护进程结论时以结论为准', () => {
  it('NORMAL（未上报而退出码 0，或任务自己上报）→ 正常', () => {
    expect(isNormalWorkerExit({ code: 0, reason: { code: 'NORMAL' } })).toBe(true)
  })

  it('**USER_STOPPED 不是故障**：被停止的 worker 以 143 / null 退出，也不能显示成异常', () => {
    expect(isNormalWorkerExit({ code: 143, reason: { code: 'USER_STOPPED' } })).toBe(true)
    expect(isNormalWorkerExit({ code: null, reason: { code: 'USER_STOPPED' } })).toBe(true)
  })

  it.each([
    'UNREPORTED_CRASH',
    'TASK_UNRESPONSIVE',
    'LOGIN_STATUS_INVALID',
    'COOKIE_INVALID',
    'ERR_INTERNET_DISCONNECTED',
    'ACCESS_IS_DENIED',
    'BROWSER_NOT_FOUND',
    'LLM_UNAVAILABLE',
    'DAEMON_HANDSHAKE_FAILED',
    'USER_REFUSED_CONTINUE'
  ])('故障类结论 %s → 异常', (reasonCode) => {
    expect(isNormalWorkerExit({ code: 1, reason: { code: reasonCode } })).toBe(false)
  })

  it('一个任务**自己说了失败**，哪怕退出码是 0 也是异常——结论比退出码更具体', () => {
    expect(isNormalWorkerExit({ code: 0, reason: { code: 'LOGIN_STATUS_INVALID' } })).toBe(false)
  })

  it('reason 为 null / 空 code 时视同没有结论，退回看退出码', () => {
    expect(isNormalWorkerExit({ code: 0, reason: null })).toBe(true)
    expect(isNormalWorkerExit({ code: 1, reason: { code: '' } })).toBe(false)
  })
})
