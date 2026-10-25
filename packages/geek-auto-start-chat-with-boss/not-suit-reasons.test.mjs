import { describe, it, expect } from 'vitest'
import { MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/dist/enums'
import { NOT_SUIT_CONDITION_REASON_MAP, resolveNotSuitReasonCodes } from './not-suit-reasons.mjs'

describe('不合适原因收集', () => {
  it('覆盖全部条件 key', () => {
    expect(Object.keys(NOT_SUIT_CONDITION_REASON_MAP).sort()).toEqual(
      ['active', 'city', 'companyName', 'jobDetail', 'salary', 'workExp'].sort()
    )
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
