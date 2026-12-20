import { describe, it, expect } from 'vitest'
import { resolveTraversalDelay } from './traversal-delay.mjs'

describe('resolveTraversalDelay', () => {
  it('宿主返回数字时以它为准', () => {
    expect(resolveTraversalDelay([300_000])).toBe(300_000)
  })

  it('多个返回值里取第一个合法数字（其它插件返回 undefined 不影响）', () => {
    expect(resolveTraversalDelay([undefined, 120_000, 9_999])).toBe(120_000)
  })

  it('没有钩子 / 没有返回值时落在默认 20–50 秒区间', () => {
    expect(resolveTraversalDelay(undefined, () => 0)).toBe(20_000)
    expect(resolveTraversalDelay([], () => 1)).toBe(50_000)
    expect(resolveTraversalDelay([undefined], () => 0.5)).toBe(35_000)
  })

  it('非法数字按「没有覆盖」处理，避免 sleep(负数) 变成忙循环', () => {
    expect(resolveTraversalDelay([-1], () => 0)).toBe(20_000)
    expect(resolveTraversalDelay([Number.NaN], () => 0)).toBe(20_000)
    expect(resolveTraversalDelay([Number.POSITIVE_INFINITY], () => 0)).toBe(20_000)
  })

  it('0 是合法覆盖（调用方显式要求立即重扫）', () => {
    expect(resolveTraversalDelay([0])).toBe(0)
  })
})
