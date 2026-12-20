import { describe, it, expect, vi } from 'vitest'
import { resolveActiveIndex, isBossNotActive, LEAST_ACTIVE_INDEX } from './boss-activeness.mjs'
import { activeDescList } from './constant.mjs'

/** 用户默认划的线是 7（本月活跃）；该用户实际配置是 9（本周活跃） */
const RANGE_DEFAULT = 7

describe('activeDescList 的形状（判定的前提）', () => {
  it('下标 0 是占位空串，不是一档真实活跃度', () => {
    expect(activeDescList[0]).toBe('')
  })

  it('从最不活跃到最活跃有序排列', () => {
    expect(activeDescList[LEAST_ACTIVE_INDEX]).toBe('半年前活跃')
    expect(activeDescList[activeDescList.length - 1]).toBe('刚刚活跃')
  })
})

describe('resolveActiveIndex —— 解析不出就按最不活跃', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['空字符串（页面给了但是空的）', ''],
    ['纯空白', '   '],
    ['非字符串', 123],
    ['对象', {}]
  ])('%s → 最不活跃，且标记为「缺失」', (_name, value) => {
    expect(resolveActiveIndex(value)).toEqual({
      index: LEAST_ACTIVE_INDEX,
      recognized: false,
      missing: true
    })
  })

  it('枚举里没有的文案 → 也按最不活跃，但标记为「不认识」而非「缺失」', () => {
    expect(resolveActiveIndex('1月内活跃')).toEqual({
      index: LEAST_ACTIVE_INDEX,
      recognized: false,
      missing: false
    })
  })

  it.each([
    ['半年前活跃', 1],
    ['本月活跃', 7],
    ['2周内活跃', 8],
    ['刚刚活跃', 13]
  ])('认识的文案 %s → 下标 %i', (desc, index) => {
    expect(resolveActiveIndex(desc)).toEqual({ index, recognized: true, missing: false })
  })
})

describe('isBossNotActive', () => {
  /**
   * 这组是回归断言。原实现只处理空字符串一种缺失形态，
   * null / undefined / 枚举外文案都会落到 `indexOf === -1`，
   * 于是 `-1 > 0` 为假、整个判定被跳过，职位被当作「活跃度合格」放行。
   */
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['空字符串', ''],
    ['枚举外的文案', '1月内活跃']
  ])('**拿不到活跃时间（%s）→ 判为不活跃，不投递**', (_name, value) => {
    expect(isBossNotActive(value, RANGE_DEFAULT)).toBe(true)
  })

  it('线上（含）的判为不活跃', () => {
    expect(isBossNotActive('本月活跃', 7)).toBe(true) // 下标 7，等于线
    expect(isBossNotActive('半年前活跃', 7)).toBe(true) // 下标 1
  })

  it('线以上的放行', () => {
    expect(isBossNotActive('2周内活跃', 7)).toBe(false) // 下标 8
    expect(isBossNotActive('刚刚活跃', 7)).toBe(false)
  })

  it('用该用户的实际配置（线=9，本周活跃）复核', () => {
    expect(isBossNotActive('本周活跃', 9)).toBe(true) // 下标 9，等于线
    expect(isBossNotActive('3日内活跃', 9)).toBe(false) // 下标 10
    expect(isBossNotActive(null, 9)).toBe(true)
  })

  describe('关闭该项筛选时', () => {
    it.each([0, -1, undefined, null, NaN])('线为 %s → 一律不拦', (range) => {
      expect(isBossNotActive('半年前活跃', range)).toBe(false)
      // 关掉筛选时，连「拿不到活跃时间」也不该拦——用户已经表示不在乎活跃度
      expect(isBossNotActive(null, range)).toBe(false)
    })
  })

  describe('文案变了要出声', () => {
    it('枚举外的文案触发告警回调', () => {
      const onUnknownDesc = vi.fn()
      isBossNotActive('1月内活跃', RANGE_DEFAULT, { onUnknownDesc })
      expect(onUnknownDesc).toHaveBeenCalledWith('1月内活跃')
    })

    it('**页面没给活跃时间不告警**——那是常见现象，刷屏反而淹没真信号', () => {
      const onUnknownDesc = vi.fn()
      isBossNotActive(null, RANGE_DEFAULT, { onUnknownDesc })
      isBossNotActive('', RANGE_DEFAULT, { onUnknownDesc })
      expect(onUnknownDesc).not.toHaveBeenCalled()
    })

    it('认识的文案不告警', () => {
      const onUnknownDesc = vi.fn()
      isBossNotActive('刚刚活跃', RANGE_DEFAULT, { onUnknownDesc })
      expect(onUnknownDesc).not.toHaveBeenCalled()
    })

    it('不传回调也不抛', () => {
      expect(() => isBossNotActive('1月内活跃', RANGE_DEFAULT)).not.toThrow()
    })
  })
})
