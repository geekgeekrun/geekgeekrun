import { describe, it, expect } from 'vitest'
import {
  recordRunOutcome,
  shouldTripRestartLimit,
  SHORT_RUN_MS,
  BREAKER_WINDOW_MS,
  BREAKER_THRESHOLD
} from './restart-breaker.js'

const T0 = 1_700_000_000_000

describe('recordRunOutcome', () => {
  it('短命运行被记入窗口', () => {
    expect(recordRunOutcome([], T0, 5_000)).toEqual([T0])
  })

  it('健康运行（≥60s）清零窗口', () => {
    const previous = [T0, T0 + 1_000, T0 + 2_000]
    expect(recordRunOutcome(previous, T0 + 3_000, SHORT_RUN_MS)).toEqual([])
    expect(recordRunOutcome(previous, T0 + 3_000, SHORT_RUN_MS + 1)).toEqual([])
  })

  it('恰好 59.999 秒仍算短命', () => {
    expect(recordRunOutcome([], T0, SHORT_RUN_MS - 1)).toEqual([T0])
  })

  it('窗口外的旧记录被剔除，窗口内的保留', () => {
    const old = T0
    const recent = T0 + BREAKER_WINDOW_MS // 窗口边界：> windowStart 才保留
    const exitAt = T0 + BREAKER_WINDOW_MS + 1_000
    const next = recordRunOutcome([old, recent], exitAt, 1_000)
    // old 落在窗口外（old <= exitAt - WINDOW），recent 在窗口内
    expect(next).toEqual([recent, exitAt])
  })

  it('不修改入参', () => {
    const input = [T0]
    recordRunOutcome(input, T0 + 1_000, 1_000)
    expect(input).toEqual([T0])
  })
})

describe('shouldTripRestartLimit', () => {
  const runs = (n: number): number[] => Array.from({ length: n }, (_, i) => T0 + i * 1_000)

  it('达到阈值即熔断', () => {
    expect(shouldTripRestartLimit(runs(BREAKER_THRESHOLD), T0 + 10_000)).toBe(true)
  })

  it('差一次不熔断', () => {
    expect(shouldTripRestartLimit(runs(BREAKER_THRESHOLD - 1), T0 + 10_000)).toBe(false)
  })

  it('窗口外的记录不计入', () => {
    // 全部落在 10 分钟之前
    const oldRuns = Array.from({ length: BREAKER_THRESHOLD }, () => T0)
    expect(shouldTripRestartLimit(oldRuns, T0 + BREAKER_WINDOW_MS + 1)).toBe(false)
  })

  it('空列表不熔断', () => {
    expect(shouldTripRestartLimit([], T0)).toBe(false)
  })
})

describe('端到端形态：连续崩溃 → 健康运行 → 再连续崩溃', () => {
  it('健康运行后需要重新累积', () => {
    let list: number[] = []
    for (let i = 0; i < BREAKER_THRESHOLD; i++) {
      list = recordRunOutcome(list, T0 + i * 1_000, 1_000)
    }
    expect(shouldTripRestartLimit(list, T0 + 20_000)).toBe(true)

    // 一次健康运行
    list = recordRunOutcome(list, T0 + 30_000, 5 * 60_000)
    expect(shouldTripRestartLimit(list, T0 + 31_000)).toBe(false)

    // 再积累，未达阈值前不熔断
    list = recordRunOutcome(list, T0 + 32_000, 1_000)
    expect(shouldTripRestartLimit(list, T0 + 33_000)).toBe(false)
  })
})
