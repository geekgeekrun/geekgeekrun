import { describe, it, expect } from 'vitest'
import { IdleTracker, IDLE_ROUNDS_THRESHOLD, IDLE_DELAY_MS } from './idle-tracker'

describe('IdleTracker', () => {
  it('未达阈值时不覆盖等待、不提示', () => {
    const t = new IdleTracker()
    for (let i = 1; i < IDLE_ROUNDS_THRESHOLD; i++) {
      expect(t.onTraversalComplete()).toEqual({})
    }
    expect(t.idleRoundCount).toBe(IDLE_ROUNDS_THRESHOLD - 1)
  })

  it('达到阈值时提示一次并放慢到 5 分钟', () => {
    const t = new IdleTracker()
    for (let i = 1; i < IDLE_ROUNDS_THRESHOLD; i++) t.onTraversalComplete()

    const outcome = t.onTraversalComplete()
    expect(outcome.delayMs).toBe(IDLE_DELAY_MS)
    expect(outcome.notice).toContain('没有新的可开聊职位')
  })

  it('同一空转周期内不重复提示，但仍保持放慢', () => {
    const t = new IdleTracker()
    for (let i = 0; i < IDLE_ROUNDS_THRESHOLD; i++) t.onTraversalComplete()

    const again = t.onTraversalComplete()
    expect(again.notice).toBeUndefined()
    expect(again.delayMs).toBe(IDLE_DELAY_MS)
  })

  it('出现新动作后清零；再次空转可重新提示', () => {
    const t = new IdleTracker()
    for (let i = 0; i < IDLE_ROUNDS_THRESHOLD; i++) t.onTraversalComplete()
    expect(t.idleRoundCount).toBe(IDLE_ROUNDS_THRESHOLD)

    t.onAction()
    expect(t.idleRoundCount).toBe(0)
    // 新周期的第 1、2 轮回到默认等待
    expect(t.onTraversalComplete()).toEqual({})
    expect(t.onTraversalComplete()).toEqual({})
    // 第 3 轮再次达到阈值：已通知标记应已随 onAction 清零，因此会再提示一次
    expect(t.onTraversalComplete().notice).toBeDefined()
  })

  it('一轮内多次动作不影响结果', () => {
    const t = new IdleTracker()
    t.onTraversalComplete()
    t.onTraversalComplete()
    t.onAction()
    t.onAction()
    expect(t.onTraversalComplete()).toEqual({})
  })
})
