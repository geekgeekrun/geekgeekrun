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
