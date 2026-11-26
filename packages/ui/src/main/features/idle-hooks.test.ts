import { describe, it, expect, vi } from 'vitest'
import { registerIdleTracking } from './idle-hooks'
import { IDLE_DELAY_MS, IDLE_ROUNDS_THRESHOLD } from './idle-tracker'

function makeFakeHooks() {
  const taps: Record<string, (...args: unknown[]) => unknown> = {}
  const idleDetected = { call: vi.fn() }
  const hooks = {
    newChatStartup: { tap: (_: string, fn: never) => (taps.newChatStartup = fn) },
    jobMarkedAsNotSuit: { tap: (_: string, fn: never) => (taps.jobMarkedAsNotSuit = fn) },
    traversalCompleted: { tap: (_: string, fn: never) => (taps.traversalCompleted = fn) },
    idleDetected
  }
  registerIdleTracking(hooks as never)
  return { taps, idleDetected }
}

describe('registerIdleTracking', () => {
  it('开聊与标记都算产出：两个钩子都会清零计数', () => {
    const { taps, idleDetected } = makeFakeHooks()
    taps.traversalCompleted()
    taps.traversalCompleted()
    taps.newChatStartup()
    // 清零后第 1 轮不触发提示
    expect(taps.traversalCompleted()).toBeUndefined()
    taps.jobMarkedAsNotSuit()
    expect(taps.traversalCompleted()).toBeUndefined()
    expect(idleDetected.call).not.toHaveBeenCalled()
  })

  it('连续空转时返回 5 分钟等待，并且只提示一次', () => {
    const { taps, idleDetected } = makeFakeHooks()
    for (let i = 1; i < IDLE_ROUNDS_THRESHOLD; i++) taps.traversalCompleted()

    expect(taps.traversalCompleted()).toBe(IDLE_DELAY_MS)
    expect(idleDetected.call).toHaveBeenCalledTimes(1)
    expect(idleDetected.call.mock.calls[0][0]).toContain('没有新的可开聊职位')

    // 继续空转：仍然放慢，但不再提示
    expect(taps.traversalCompleted()).toBe(IDLE_DELAY_MS)
    expect(idleDetected.call).toHaveBeenCalledTimes(1)
  })
})
