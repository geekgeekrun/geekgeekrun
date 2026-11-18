import { describe, it, expect } from 'vitest'
import {
  pickCityMismatchJobIds,
  pickSalaryMismatchJobIds,
  pickSalaryTypeMismatchJobIds,
  pickSalaryUnparsableJobIds,
  shouldPreBlockByCity
} from './job-prefilter.mjs'
import { MarkAsNotSuitOp } from '@geekgeekrun/sqlite-plugin/dist/enums.js'

const NO_OP = MarkAsNotSuitOp.NO_OP
const MARK_ON_BOSS = MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS

const JOBS = [
  { encryptJobId: 'j-bj', cityName: '北京' },
  { encryptJobId: 'j-sh', cityName: '上海' },
  { encryptJobId: 'j-cd', cityName: '成都' }
]

const base = {
  expectCityList: [],
  expectCityNotMatchStrategy: NO_OP,
  expectWorkExpList: undefined,
  expectWorkExpNotMatchStrategy: undefined,
  isSalaryFilterEnabled: false,
  salaryNotMatchStrategyScope: NO_OP
}

describe('按城市预屏蔽的触发条件', () => {
  it('用户填了城市且城市策略是「只跳过」→ 预屏蔽', () => {
    expect(
      shouldPreBlockByCity({ ...base, expectCityList: ['北京'] })
    ).toBe(true)
  })

  it('**没填城市时一律不预屏蔽**——这是本模块存在的理由', () => {
    expect(shouldPreBlockByCity({ ...base, expectCityList: [] })).toBe(false)
    expect(shouldPreBlockByCity({ ...base, expectCityList: undefined })).toBe(false)
  })

  it('城市策略是「标记不合适」时不预屏蔽——预屏蔽会让它失去被标记的机会', () => {
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS
      })
    ).toBe(false)
  })

  it('工作经验 / 薪资处于「只跳过」时，也会带动城市预屏蔽（保留原行为）', () => {
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS,
        expectWorkExpNotMatchStrategy: NO_OP,
        expectWorkExpList: ['3-5年']
      })
    ).toBe(true)
    expect(
      shouldPreBlockByCity({
        ...base,
        expectCityList: ['北京'],
        expectCityNotMatchStrategy: MARK_ON_BOSS,
        isSalaryFilterEnabled: true,
        salaryNotMatchStrategyScope: NO_OP
      })
    ).toBe(true)
  })
})

describe('pickCityMismatchJobIds', () => {
  it('只屏蔽城市不在清单里的', () => {
    expect(
      pickCityMismatchJobIds(JOBS, { ...base, expectCityList: ['北京', '上海'] })
    ).toEqual(['j-cd'])
  })

  /**
   * 这条是回归断言。原实现的循环体不检查城市清单是否为空，
   * 而触发它的可以是薪资那一条——于是「只设了薪资下限、没填城市」的用户
   * 会被屏蔽掉**列表里的每一个岗位**，最后报「当前筛选条件下找不到岗位」。
   * 默认模板正好就是这个组合（城市 []、薪资策略缺省为 NO_OP）。
   */
  it('**只设薪资、没填城市 → 一个都不屏蔽**（原实现在这里会屏蔽全部）', () => {
    const ids = pickCityMismatchJobIds(JOBS, {
      ...base,
      expectCityList: [],
      isSalaryFilterEnabled: true,
      salaryNotMatchStrategyScope: NO_OP
    })
    expect(ids).toEqual([])
  })

  it('只设工作经验、没填城市 → 同样一个都不屏蔽', () => {
    expect(
      pickCityMismatchJobIds(JOBS, {
        ...base,
        expectCityList: [],
        expectWorkExpNotMatchStrategy: NO_OP,
        expectWorkExpList: ['3-5年']
      })
    ).toEqual([])
  })

  it('城市全都在清单里 → 空', () => {
    expect(
      pickCityMismatchJobIds(JOBS, { ...base, expectCityList: ['北京', '上海', '成都'] })
    ).toEqual([])
  })

  it.each([undefined, null, []])('岗位列表为 %s 时不抛错', (list) => {
    expect(pickCityMismatchJobIds(list, { ...base, expectCityList: ['北京'] })).toEqual([])
  })

  it('缺 encryptJobId 的脏数据被跳过，不会把 undefined 塞进屏蔽集合', () => {
    expect(
      pickCityMismatchJobIds([{ cityName: '成都' }, { encryptJobId: '', cityName: '成都' }], {
        ...base,
        expectCityList: ['北京']
      })
    ).toEqual([])
  })
})

describe('pickSalaryMismatchJobIds', () => {
  const jobs = [
    { encryptJobId: 'k', salaryDesc: '20-35K' },
    { encryptJobId: 'day', salaryDesc: '1000-1200元/天' },
    { encryptJobId: 'negotiable', salaryDesc: '面议' }
  ]

  it('未勾选类型与类型未知都算不合适', () => {
    expect(
      pickSalaryMismatchJobIds(jobs, {
        expectSalaryTypeList: [1],
        expectSalaryLow: 20,
        expectSalaryHigh: 35
      })
    ).toEqual(['day', 'negotiable'])
  })

  it('已勾选类型按各自区间判断', () => {
    expect(
      pickSalaryMismatchJobIds(jobs, {
        expectSalaryTypeList: [1, 4],
        expectSalaryLow: 20,
        expectSalaryHigh: 35,
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200
      })
    ).toEqual(['negotiable'])
  })

  it('五种类型全选且无区间时薪资维度不参与', () => {
    expect(
      pickSalaryMismatchJobIds(jobs, { expectSalaryTypeList: [1, 2, 3, 4, 5] })
    ).toEqual([])
  })

  it('类型未知且没有填写范围时放行', () => {
    expect(
      pickSalaryMismatchJobIds(jobs, {
        expectSalaryTypeList: [1]
      })
    ).toEqual(['day'])
  })

  it('缺失/空列表不抛错', () => {
    expect(pickSalaryMismatchJobIds(undefined, { expectSalaryTypeList: [1] })).toEqual([])
    expect(pickSalaryMismatchJobIds([], { expectSalaryTypeList: [1] })).toEqual([])
  })
})

describe('pickSalaryTypeMismatchJobIds（只处理已知类型）', () => {
  const jobs = [
    { encryptJobId: 'k', salaryDesc: '20-35K' },
    { encryptJobId: 'day-low', salaryDesc: '100元/天' },
    { encryptJobId: 'day-ok', salaryDesc: '1000-1200元/天' },
    { encryptJobId: 'negotiable', salaryDesc: '面议' }
  ]

  it('不看类型内区间，也不把类型未知算作类型不匹配', () => {
    expect(
      pickSalaryTypeMismatchJobIds(jobs, {
        expectSalaryTypeList: [1, 4],
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200
      })
    ).toEqual([])
  })

  it('已知类型不在白名单才算类型不匹配', () => {
    expect(pickSalaryTypeMismatchJobIds(jobs, { expectSalaryTypeList: [1] })).toEqual([
      'day-ok'
    ])
  })

  it('五种类型全选时类型门槛不生效', () => {
    expect(
      pickSalaryTypeMismatchJobIds(jobs, { expectSalaryTypeList: [1, 2, 3, 4, 5] })
    ).toEqual([])
  })
})

describe('pickSalaryUnparsableJobIds（只在填写范围时跳过）', () => {
  const jobs = [
    { encryptJobId: 'k', salaryDesc: '20-35K' },
    { encryptJobId: 'day-low', salaryDesc: '100元/天' },
    { encryptJobId: 'day-ok', salaryDesc: '1000-1200元/天' },
    { encryptJobId: 'negotiable', salaryDesc: '面议' }
  ]

  it('填写了任一期望范围时，把无法解析的薪酬挑出来', () => {
    expect(
      pickSalaryUnparsableJobIds(jobs, {
        expectSalaryTypeList: [1],
        expectSalaryLow: 20
      })
    ).toEqual(['day-low', 'negotiable'])
  })

  it('一个范围都没填时不跳过', () => {
    expect(pickSalaryUnparsableJobIds(jobs, { expectSalaryTypeList: [1] })).toEqual([])
  })
})

describe('显式空白名单的预筛行为', () => {
  const jobs = [
    { encryptJobId: 'k', salaryDesc: '20-35K' },
    { encryptJobId: 'day', salaryDesc: '1000-1200元/天' },
    { encryptJobId: 'negotiable', salaryDesc: '面议' }
  ]

  it('已知类型全部判为类型不匹配；未知类型在无区间时放行', () => {
    expect(
      pickSalaryTypeMismatchJobIds(jobs, { expectSalaryTypeList: [] })
    ).toEqual(['k', 'day'])
    expect(pickSalaryMismatchJobIds(jobs, { expectSalaryTypeList: [] })).toEqual(['k', 'day'])
  })
})

describe('五种计薪方式的列表预筛', () => {
  const jobs = [
    { encryptJobId: 'k', salaryDesc: '20-35K' },
    { encryptJobId: 'month', salaryDesc: '10000-15000元/月' },
    { encryptJobId: 'week', salaryDesc: '1000-1200元/周' },
    { encryptJobId: 'day', salaryDesc: '1000-1200元/天' },
    { encryptJobId: 'hour', salaryDesc: '100-500元/时' },
    { encryptJobId: 'single', salaryDesc: '200元/天' },
    { encryptJobId: 'negotiable', salaryDesc: '面议' }
  ]
  const allTypes = [1, 2, 3, 4, 5]
  const matchingRanges = {
    expectSalaryLow: 30,
    expectSalaryHigh: 40,
    expectSalaryMonthYuanLow: 12000,
    expectSalaryMonthYuanHigh: 20000,
    expectSalaryWeekYuanLow: 1100,
    expectSalaryWeekYuanHigh: 1500,
    expectSalaryDayYuanLow: 1100,
    expectSalaryDayYuanHigh: 1500,
    expectSalaryHourYuanLow: 300,
    expectSalaryHourYuanHigh: 800
  }

  it('全部类型且区间都相交时，只挑出无法解析的薪酬', () => {
    expect(
      pickSalaryMismatchJobIds(jobs, {
        expectSalaryTypeList: allTypes,
        ...matchingRanges
      })
    ).toEqual(['single', 'negotiable'])
  })

  it('全部类型且不填区间时，薪资维度不参与', () => {
    expect(pickSalaryMismatchJobIds(jobs, { expectSalaryTypeList: allTypes })).toEqual([])
  })

  it('类型白名单只挑已知类型，不把无法解析的薪酬算进去', () => {
    expect(
      pickSalaryTypeMismatchJobIds(jobs, {
        expectSalaryTypeList: [1],
        ...matchingRanges
      })
    ).toEqual(['month', 'week', 'day', 'hour'])
  })

  it.each([
    ['月薪 K', 'k', { expectSalaryLow: 36, expectSalaryHigh: 50 }],
    [
      '元/月',
      'month',
      { expectSalaryMonthYuanLow: 15001, expectSalaryMonthYuanHigh: 30000 }
    ],
    ['元/周', 'week', { expectSalaryWeekYuanLow: 1201, expectSalaryWeekYuanHigh: 2000 }],
    ['元/天', 'day', { expectSalaryDayYuanLow: 1201, expectSalaryDayYuanHigh: 2000 }],
    ['元/时', 'hour', { expectSalaryHourYuanLow: 501, expectSalaryHourYuanHigh: 1000 }]
  ])('%s 的区间不相交时只挑出该类型（以及无法解析的薪酬）', (_label, id, miss) => {
    expect(
      pickSalaryMismatchJobIds(jobs, {
        expectSalaryTypeList: allTypes,
        ...matchingRanges,
        ...miss
      })
    ).toEqual([id, 'single', 'negotiable'])
  })

  it('类型 1 年包区间按发薪月数折算后判断', () => {
    const annualJobs = [{ encryptJobId: 'annual', salaryDesc: '10-20K·13薪' }]
    expect(
      pickSalaryMismatchJobIds(annualJobs, {
        expectSalaryTypeList: [1],
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 26,
        expectSalaryHigh: 30
      })
    ).toEqual([])
    expect(
      pickSalaryMismatchJobIds(annualJobs, {
        expectSalaryTypeList: [1],
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 27,
        expectSalaryHigh: 30
      })
    ).toEqual(['annual'])
  })

  it('无法解析的薪酬只在任一已选区间存在时挑出', () => {
    expect(
      pickSalaryUnparsableJobIds(jobs, {
        expectSalaryTypeList: [5],
        expectSalaryHourYuanLow: 300
      })
    ).toEqual(['single', 'negotiable'])
    expect(
      pickSalaryUnparsableJobIds(jobs, { expectSalaryTypeList: [5] })
    ).toEqual([])
  })
})
