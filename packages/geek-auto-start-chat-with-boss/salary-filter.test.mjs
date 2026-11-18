import { describe, it, expect } from 'vitest'
import {
  parseSalaryBound,
  normalizeExpectInterval,
  isSalaryFilterConfigured,
  isAnySalaryRangeConfigured,
  normalizeAllowedSalaryTypes,
  resolveJobSalaryType,
  toJobInterval,
  isSalarySuit,
  buildSalaryTypeRanges,
  isSalaryFilterDimensionEnabled
} from './salary-filter.mjs'
import { parseSalary } from '@geekgeekrun/utils/parser.mjs'
import { SalaryCalculateWay, SalaryType } from '@geekgeekrun/sqlite-plugin/dist/enums.js'

const MONTH = SalaryCalculateWay.MONTH_SALARY
const ANNUAL = SalaryCalculateWay.ANNUAL_PACKAGE

/** 用页面上实际显示的文案驱动，避免手写 jobSalary 把 parseSalary 的行为一起假设掉 */
const suit = (salaryDesc, expectLow, expectHigh, calculateWay = MONTH, allowedTypes) =>
  isSalarySuit({
    jobSalary: parseSalary(salaryDesc),
    expectLow,
    expectHigh,
    calculateWay,
    allowedTypes
  })

const suitType = (salaryDesc, allowedTypes, typeRanges) =>
  isSalarySuit({
    jobSalary: parseSalary(salaryDesc),
    allowedTypes,
    typeRanges
  })

describe('薪资匹配语义 = 区间有交集，端点闭合', () => {
  // ── 用户列出的六条 ──
  it.each([
    ['下限 7、上限留空', 7, null, true],
    ['下限 19、上限 100', 19, 100, true],
    ['下限 20、上限 20（只在端点相碰）', 20, 20, true],
    ['下限留空、上限 20', null, 20, true],
    ['两侧都留空（等于没设筛选）', null, null, true],
    ['下限留空、上限 7（整段都低于岗位下限）', null, 7, false]
  ])('页面展示 10-20K，%s → %s', (_name, low, high, expected) => {
    expect(suit('10-20K', low, high)).toBe(expected)
  })

  // ── 用户没列、但同样该钉住的 ──
  it('对称的另一侧：下限 25、上限留空（整段都高于岗位上限）→ 不投递', () => {
    expect(suit('10-20K', 25, null)).toBe(false)
  })

  it('端点相碰的另一侧：下限 10、上限 10 → 投递', () => {
    expect(suit('10-20K', 10, 10)).toBe(true)
  })

  it('差一块钱就不碰：上限 9.9 → 不投递；上限 10 → 投递', () => {
    expect(suit('10-20K', null, 9.9)).toBe(false)
    expect(suit('10-20K', null, 10)).toBe(true)
  })

  it('用户区间完全包住岗位区间 → 投递', () => {
    expect(suit('10-20K', 5, 50)).toBe(true)
  })

  it('岗位区间完全包住用户区间 → 投递', () => {
    expect(suit('10-50K', 20, 30)).toBe(true)
  })

  it('**上下限填反了也要能用**——按区间处理，不是按「先填的是下限」', () => {
    expect(suit('10-20K', 100, 19)).toBe(true)
    expect(suit('10-20K', 7, 5)).toBe(false)
  })

  it('小数边界', () => {
    expect(suit('10.5-20K', null, 10.4)).toBe(false)
    expect(suit('10.5-20K', null, 10.5)).toBe(true)
  })

  it('类型未知（面议）不通过类型门槛——未勾选类型一律不投', () => {
    expect(suit('面议', 50, 60)).toBe(false)
    expect(suit('面议', 50, 60, MONTH, [1, 2, 3, 4, 5])).toBe(false)
  })
})

describe('多计薪方式：先判类型，再按类型区间比较', () => {
  it('日薪职位只在类型 4 被勾选时通过', () => {
    expect(suit('1000-1200元/天', 1000, 1200, MONTH, [1])).toBe(false)
    expect(
      suitType('1000-1200元/天', [4], {
        [SalaryType.DAY_YUAN]: { low: 1000, high: 1200 }
      })
    ).toBe(true)
  })

  it('未勾选类型无论区间是否相交都不投', () => {
    expect(suit('300-500元/天', 50, 60, MONTH, [1])).toBe(false)
  })

  it('元/月与 K/月是两种类型，不混用区间', () => {
    expect(
      suitType('10000-15000元/月', [2], {
        [SalaryType.MONTH_YUAN]: { low: 12000, high: 20000 }
      })
    ).toBe(true)
    expect(suit('10000-15000元/月', 20, 35, MONTH, [1])).toBe(false)
  })

  it('已勾选类型但未填区间时不设限', () => {
    expect(suitType('1000-1200元/天', [4], { [SalaryType.DAY_YUAN]: {} })).toBe(true)
  })

  it('按类型映射传区间', () => {
    expect(
      suitType('1000-1200元/天', [4], {
        [SalaryType.DAY_YUAN]: { low: 1000, high: 1200 }
      })
    ).toBe(true)
    expect(
      suitType('1000-1200元/天', [4], {
        [SalaryType.DAY_YUAN]: { low: 1201, high: null }
      })
    ).toBe(false)
  })
})

describe('四种元计薪方式逐一类比较', () => {
  const TYPE_CASES = [
    {
      type: SalaryType.MONTH_YUAN,
      desc: '10000-15000元/月',
      lowField: 'expectSalaryMonthYuanLow',
      highField: 'expectSalaryMonthYuanHigh',
      jobHigh: 15000,
      range: { low: 12000, high: 20000 },
      disjoint: { low: 15001, high: null }
    },
    {
      type: SalaryType.WEEK_YUAN,
      desc: '1000-1200元/周',
      lowField: 'expectSalaryWeekYuanLow',
      highField: 'expectSalaryWeekYuanHigh',
      jobHigh: 1200,
      range: { low: 1100, high: 1500 },
      disjoint: { low: 1201, high: null }
    },
    {
      type: SalaryType.DAY_YUAN,
      desc: '1000-1200元/天',
      lowField: 'expectSalaryDayYuanLow',
      highField: 'expectSalaryDayYuanHigh',
      jobHigh: 1200,
      range: { low: 1100, high: 1500 },
      disjoint: { low: 1201, high: null }
    },
    {
      type: SalaryType.HOUR_YUAN,
      desc: '100-500元/时',
      lowField: 'expectSalaryHourYuanLow',
      highField: 'expectSalaryHourYuanHigh',
      jobHigh: 500,
      range: { low: 300, high: 800 },
      disjoint: { low: 501, high: null }
    }
  ]

  it.each(TYPE_CASES)(
    '$desc：区间相交投递、不相交不投、端点相碰投递、未填区间不设限',
    ({ type, desc, jobHigh, range, disjoint }) => {
      expect(suitType(desc, [type], { [type]: range })).toBe(true)
      expect(suitType(desc, [type], { [type]: disjoint })).toBe(false)
      expect(suitType(desc, [type], { [type]: { low: null, high: null } })).toBe(true)
      expect(suitType(desc, [type], { [type]: { low: jobHigh, high: null } })).toBe(true)
      expect(suitType(desc, [type], { [type]: { low: disjoint.low, high: null } })).toBe(false)
    }
  )

  it.each(TYPE_CASES)('$desc：类型未勾选时无论区间都投不出去', ({ type, desc, range }) => {
    expect(suitType(desc, [1], { [type]: range })).toBe(false)
  })

  it.each(TYPE_CASES)('$desc：只使用本类型的区间，不串用其它类型', ({ type, desc }) => {
    expect(
      suitType(desc, [type, SalaryType.MONTH_K], {
        [SalaryType.MONTH_K]: { low: 1, high: 2 }
      })
    ).toBe(true)
  })

  it.each(TYPE_CASES)(
    '$desc：isAnySalaryRangeConfigured 只统计已勾选类型的区间',
    ({ type, lowField, highField }) => {
      expect(
        isAnySalaryRangeConfigured({
          allowedTypes: [type],
          [lowField]: 1,
          [highField]: 2
        })
      ).toBe(true)
      expect(
        isAnySalaryRangeConfigured({
          allowedTypes: [SalaryType.MONTH_K],
          [lowField]: 1,
          [highField]: 2
        })
      ).toBe(false)
    }
  )

  it('buildSalaryTypeRanges 映射五种类型的扁平字段', () => {
    expect(
      buildSalaryTypeRanges({
        expectSalaryLow: 20,
        expectSalaryHigh: 35,
        expectSalaryCalculateWay: MONTH,
        expectSalaryMonthYuanLow: 10000,
        expectSalaryMonthYuanHigh: 15000,
        expectSalaryWeekYuanLow: 1000,
        expectSalaryWeekYuanHigh: 1200,
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200,
        expectSalaryHourYuanLow: 100,
        expectSalaryHourYuanHigh: 500
      })
    ).toEqual({
      [SalaryType.MONTH_K]: { low: 20, high: 35, calculateWay: MONTH },
      [SalaryType.MONTH_YUAN]: { low: 10000, high: 15000 },
      [SalaryType.WEEK_YUAN]: { low: 1000, high: 1200 },
      [SalaryType.DAY_YUAN]: { low: 1000, high: 1200 },
      [SalaryType.HOUR_YUAN]: { low: 100, high: 500 }
    })
  })
})

describe('计薪方式白名单与历史数据兼容', () => {
  it('缺省白名单为 [1]', () => {
    expect(normalizeAllowedSalaryTypes(undefined)).toEqual([1])
    expect(normalizeAllowedSalaryTypes(null)).toEqual([1])
    expect(normalizeAllowedSalaryTypes('1')).toEqual([1])
  })

  it('显式空数组保留为空，不回落默认值', () => {
    expect(normalizeAllowedSalaryTypes([])).toEqual([])
  })

  it('非法值被忽略并去重排序', () => {
    expect(normalizeAllowedSalaryTypes([4, 1, 4, 9, 0, 2.5, '3'])).toEqual([1, 3, 4])
  })

  it('历史行没有类型但有数值时按类型 1 读取', () => {
    expect(resolveJobSalaryType({ low: 20, high: 35, month: 14 })).toBe(1)
  })

  it('类型未知且无可用数值时返回 null', () => {
    expect(resolveJobSalaryType({ low: null, high: null })).toBeNull()
    expect(resolveJobSalaryType(parseSalary('面议'))).toBeNull()
  })

  it('isAnySalaryRangeConfigured 只看已勾选类型的区间', () => {
    expect(
      isAnySalaryRangeConfigured({
        allowedTypes: [1],
        expectSalaryLow: 20,
        expectSalaryHigh: 35
      })
    ).toBe(true)
    expect(
      isAnySalaryRangeConfigured({
        allowedTypes: [1],
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200
      })
    ).toBe(false)
    expect(
      isAnySalaryRangeConfigured({
        allowedTypes: [1, 4],
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200
      })
    ).toBe(true)
  })
})

describe('薪资维度是否参与判定', () => {
  it('五种全选且未填区间 → 不参与', () => {
    expect(isSalaryFilterDimensionEnabled({ allowedTypes: [1, 2, 3, 4, 5] })).toBe(false)
  })

  it('只勾选部分类型 → 即使没填区间也参与（类型门槛）', () => {
    expect(isSalaryFilterDimensionEnabled({ allowedTypes: [1] })).toBe(true)
    expect(isSalaryFilterDimensionEnabled({ allowedTypes: [2, 5] })).toBe(true)
  })

  it('显式空白名单视为无效配置，参与判定', () => {
    expect(isSalaryFilterDimensionEnabled({ allowedTypes: [] })).toBe(true)
  })

  it('五种全选但任一类型有区间 → 参与', () => {
    expect(
      isSalaryFilterDimensionEnabled({
        allowedTypes: [1, 2, 3, 4, 5],
        expectSalaryDayYuanLow: 1000
      })
    ).toBe(true)
  })
})

describe('parseSalaryBound —— 哪些值算「没设」', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['空字符串', ''],
    ['纯空白', '   '],
    ['非数字', 'abc'],
    ['负数（填了也没有意义）', -3],
    ['0', 0],
    ['字符串 0', '0']
  ])('%s → 不设限', (_name, value) => {
    expect(parseSalaryBound(value)).toBeNull()
  })

  it('**0 必须按「没设」处理**：当成真实上限会把所有岗位都拦下', () => {
    expect(suit('10-20K', null, 0)).toBe(true)
  })

  it.each([
    [7, 7],
    ['7', 7],
    ['12.5', 12.5],
    ['20k', 20]
  ])('%s → %s', (value, expected) => {
    expect(parseSalaryBound(value)).toBe(expected)
  })
})

describe('normalizeExpectInterval / isSalaryFilterConfigured', () => {
  it('两侧都给出时保证 low <= high', () => {
    expect(normalizeExpectInterval(50, 20)).toEqual([20, 50])
    expect(normalizeExpectInterval(20, 50)).toEqual([20, 50])
  })

  it('有一侧没设就原样保留 null，不去猜', () => {
    expect(normalizeExpectInterval(20, null)).toEqual([20, null])
    expect(normalizeExpectInterval('', 20)).toEqual([null, 20])
  })

  it('两侧都没设 = 没开筛选', () => {
    expect(isSalaryFilterConfigured(null, null)).toBe(false)
    expect(isSalaryFilterConfigured('', '')).toBe(false)
    expect(isSalaryFilterConfigured(0, 0)).toBe(false)
  })

  it('任一侧设了就算开了', () => {
    expect(isSalaryFilterConfigured(7, null)).toBe(true)
    expect(isSalaryFilterConfigured(null, 7)).toBe(true)
  })
})

describe('按年包比较', () => {
  it('月薪 × 发薪月数 ÷ 10 折算成万/年', () => {
    expect(toJobInterval(parseSalary('10-20K·13薪'), ANNUAL)).toEqual([13, 26])
  })

  it('岗位没写几薪时按 12 个月算', () => {
    expect(toJobInterval(parseSalary('10-20K'), ANNUAL)).toEqual([12, 24])
  })

  it('10-20K·13薪（13-26万）vs 期望 30 万起 → 不投递', () => {
    expect(suit('10-20K·13薪', 30, null, ANNUAL)).toBe(false)
  })

  it('10-20K·13薪 vs 期望 26 万起（端点相碰）→ 投递', () => {
    expect(suit('10-20K·13薪', 26, null, ANNUAL)).toBe(true)
  })

  it('同一岗位同一个数字，按月薪比和按年包比结论可以相反——这是口径不同，不是 bug', () => {
    expect(suit('10-20K·13薪', 25, null, MONTH)).toBe(false)
    expect(suit('10-20K·13薪', 25, null, ANNUAL)).toBe(true)
  })
})

describe('未知的比较口径', () => {
  it('不按一个没定义的口径拦岗位', () => {
    expect(suit('10-20K', 999, null, 999)).toBe(true)
  })
})
