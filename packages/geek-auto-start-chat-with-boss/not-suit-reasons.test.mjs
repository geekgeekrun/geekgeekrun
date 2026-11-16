import { describe, it, expect } from 'vitest'
import { MarkAsNotSuitOp, MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/dist/enums'
import {
  NOT_SUIT_CONDITION_REASON_MAP,
  buildNotSuitConditionMap,
  pickNotSuitMarkCondition,
  resolveNotSuitReasonCodes
} from './not-suit-reasons.mjs'

describe('不合适原因收集', () => {
  it('覆盖全部条件 key', () => {
    expect(Object.keys(NOT_SUIT_CONDITION_REASON_MAP).sort()).toEqual(
      ['active', 'city', 'companyName', 'jobDetail', 'salary', 'salaryUnparsable', 'workExp'].sort()
    )
  })

  it('条件 key 的声明顺序就是旧实现的标记优先级', () => {
    expect(Object.keys(NOT_SUIT_CONDITION_REASON_MAP)).toEqual([
      'companyName',
      'active',
      'city',
      'workExp',
      'jobDetail',
      'salary',
      'salaryUnparsable'
    ])
  })

  it('一次命中多个条件时返回全部原因，而不是只取第一个', () => {
    const codes = resolveNotSuitReasonCodes({
      companyName: 1,
      city: 3,
      salary: 3
    })
    expect(codes).toEqual([
      MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT,
      MarkAsNotSuitReason.JOB_CITY_NOT_SUIT,
      MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT
    ])
  })

  it('未知 key 被忽略，重复原因只保留一次', () => {
    expect(resolveNotSuitReasonCodes({ city: 1, other: 1 })).toEqual([
      MarkAsNotSuitReason.JOB_CITY_NOT_SUIT
    ])
  })

  it('没有命中时返回空数组', () => {
    expect(resolveNotSuitReasonCodes({})).toEqual([])
    expect(resolveNotSuitReasonCodes(null)).toEqual([])
  })
})

describe('正则模式的标记条件', () => {
  it('按旧实现的固定顺序排列，不受原因码传入顺序影响', () => {
    const map = buildNotSuitConditionMap(
      ['SALARY_UNPARSABLE', 'CITY_MISMATCH', 'BOSS_INACTIVE'],
      { salaryUnparsable: 3, city: 2, active: 1 }
    )
    expect(Object.keys(map)).toEqual(['active', 'city', 'salaryUnparsable'])
  })

  it('可解析的薪资不匹配走 salary，无法解析走 salaryUnparsable', () => {
    expect(buildNotSuitConditionMap(['SALARY_MISMATCH'], { salary: 1 })).toEqual({ salary: 1 })
    expect(
      buildNotSuitConditionMap(['SALARY_UNPARSABLE'], { salary: 1, salaryUnparsable: 3 })
    ).toEqual({ salaryUnparsable: 3 })
  })

  it('未配置策略的条件也保留，原因仍会记录', () => {
    const map = buildNotSuitConditionMap(['WORK_EXP_MISMATCH'], {})
    expect('workExp' in map).toBe(true)
    expect(resolveNotSuitReasonCodes(map)).toEqual([MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT])
  })

  it('评估器独有、worker 不执行标记的原因不会进 map', () => {
    const map = buildNotSuitConditionMap(['COMPANY_NOT_ALLOWED', 'DEGREE_MISMATCH'], {
      companyName: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
    })
    expect(map).toEqual({})
  })

  it('没有命中时返回空 map', () => {
    expect(buildNotSuitConditionMap([], {})).toEqual({})
    expect(buildNotSuitConditionMap(null)).toEqual({})
  })
})

describe('标记策略优先级', () => {
  it('BOSS 标记优先于本地标记与 NO_OP', () => {
    expect(
      pickNotSuitMarkCondition({
        city: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
        active: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
      })
    ).toBe('active')
  })

  it('没有 BOSS 时选本地标记，再退到 NO_OP', () => {
    expect(
      pickNotSuitMarkCondition({
        companyName: MarkAsNotSuitOp.NO_OP,
        city: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
      })
    ).toBe('city')
    expect(pickNotSuitMarkCondition({ companyName: MarkAsNotSuitOp.NO_OP })).toBe('companyName')
  })

  it('同一优先级按固定顺序取第一个，不依赖对象插入顺序', () => {
    expect(
      pickNotSuitMarkCondition({
        salary: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
        city: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
        active: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
      })
    ).toBe('active')
  })

  it('没有可执行策略时返回 null', () => {
    expect(pickNotSuitMarkCondition({})).toBe(null)
    expect(pickNotSuitMarkCondition(null)).toBe(null)
    expect(pickNotSuitMarkCondition({ city: 'unknown' })).toBe(null)
  })
})

// f5e0546 重构时这段逻辑被删掉过；下面用旧实现的逐字写法做等价性比对，
// 覆盖原因码的全部子集，防止顺序或优先级再次漂移。
const ALL_REASON_CODES = [
  'COMPANY_BLOCKED',
  'BOSS_INACTIVE',
  'CITY_MISMATCH',
  'WORK_EXP_MISMATCH',
  'JOB_DETAIL_MISMATCH',
  'SALARY_MISMATCH',
  'SALARY_UNPARSABLE'
]

function legacyBuildConditionMap(codes, strategies) {
  const map = {}
  if (codes.includes('COMPANY_BLOCKED')) map.companyName = strategies.companyName
  if (codes.includes('BOSS_INACTIVE')) map.active = strategies.active
  if (codes.includes('CITY_MISMATCH')) map.city = strategies.city
  if (codes.includes('WORK_EXP_MISMATCH')) map.workExp = strategies.workExp
  if (codes.includes('JOB_DETAIL_MISMATCH')) map.jobDetail = strategies.jobDetail
  if (codes.includes('SALARY_MISMATCH')) {
    map.salary = strategies.salary
  }
  if (codes.includes('SALARY_UNPARSABLE')) {
    map.salaryUnparsable = strategies.salaryUnparsable
  }
  return map
}

function legacyPickCondition(map) {
  const keys = Object.keys(map)
  for (const strategy of [
    MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
    MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
    MarkAsNotSuitOp.NO_OP
  ]) {
    const key = keys.find((it) => map[it] === strategy)
    if (key !== undefined) return key
  }
  return null
}

describe('与旧实现等价', () => {
  it('原因码全部子集 × 策略组合的结果一致', () => {
    const boss = MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS
    const local = MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
    const noop = MarkAsNotSuitOp.NO_OP
    const strategySets = [
      { companyName: boss, active: boss, city: boss, workExp: boss, jobDetail: boss, salary: boss, salaryUnparsable: noop },
      { companyName: local, active: local, city: local, workExp: local, jobDetail: local, salary: local, salaryUnparsable: noop },
      { companyName: noop, active: noop, city: noop, workExp: noop, jobDetail: noop, salary: noop, salaryUnparsable: noop },
      { companyName: noop, active: local, city: boss, workExp: noop, jobDetail: boss, salary: local, salaryUnparsable: noop }
    ]

    for (let mask = 0; mask < 1 << ALL_REASON_CODES.length; mask += 1) {
      const codes = ALL_REASON_CODES.filter((_, index) => mask & (1 << index))
      for (const strategies of strategySets) {
        const actual = buildNotSuitConditionMap(codes, strategies)
        const legacy = legacyBuildConditionMap(codes, strategies)
        expect(Object.keys(actual)).toEqual(Object.keys(legacy))
        expect(actual).toEqual(legacy)
        expect(resolveNotSuitReasonCodes(actual)).toEqual(resolveNotSuitReasonCodes(legacy))
        expect(pickNotSuitMarkCondition(actual)).toBe(legacyPickCondition(legacy))
      }
    }
  })
})
