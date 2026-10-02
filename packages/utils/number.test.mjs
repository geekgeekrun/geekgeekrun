import { describe, it, expect } from 'vitest'
import { hasIntersection } from './number.mjs'

describe('hasIntersection', () => {
  it('相交的有界区间返回 true', () => {
    expect(hasIntersection([1, 5], [3, 7])).toBe(true)
  })

  it('不相交的有界区间返回 false', () => {
    expect(hasIntersection([1, 3], [5, 7])).toBe(false)
  })

  it('端点相接视为相交（闭区间）', () => {
    expect(hasIntersection([1, 5], [5, 9])).toBe(true)
  })

  it('下界为 null 视为 -Infinity', () => {
    expect(hasIntersection([null, 5], [3, 7])).toBe(true)
    expect(hasIntersection([null, 5], [10, 20])).toBe(false)
  })

  it('上界为 null 视为 +Infinity', () => {
    expect(hasIntersection([10, null], [12, 15])).toBe(true)
    expect(hasIntersection([10, null], [1, 5])).toBe(false)
  })

  it('undefined 与 null 同样按无穷处理', () => {
    expect(hasIntersection([1, undefined], [10, 12])).toBe(true)
    expect(hasIntersection([undefined, undefined], [3, 7])).toBe(true)
  })

  it('双侧全开区间与任意区间必相交', () => {
    expect(hasIntersection([null, null], [3, 7])).toBe(true)
    expect(hasIntersection([1, 5], [null, null])).toBe(true)
  })
})

describe('NaN 一律抛错，不静默返回 false', () => {
  /**
   * 来历：薪资筛选的用户边界经 `parseFloat(x) || null` 归一，`||` 把 NaN 变成 null。
   * 若有人把它「修」成看起来更正确的 `?? null`，NaN 就会流到这里——
   * 而 `任何数 <= NaN` 恒为 false，「有一侧没填」会被悄悄翻译成「所有岗位都不匹配」，
   * 从外面看只是「一个也投不出去」，没有任何线索指向这里。
   */
  it('第一个区间含 NaN', () => {
    expect(() => hasIntersection([NaN, 20], [1, 5])).toThrow(/NaN/)
  })

  it('第二个区间含 NaN', () => {
    expect(() => hasIntersection([10, 20], [7, NaN])).toThrow(/NaN/)
  })

  it('报错里要说清楚该传什么', () => {
    expect(() => hasIntersection([10, 20], [NaN, 20])).toThrow(/null\/undefined/)
  })

  it('不设限仍然用 null / undefined 表达', () => {
    expect(hasIntersection([10, 20], [7, null])).toBe(true)
    expect(hasIntersection([10, 20], [undefined, 20])).toBe(true)
    expect(hasIntersection([10, 20], [null, null])).toBe(true)
  })
})
