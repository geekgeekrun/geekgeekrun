import { describe, it, expect } from 'vitest'
import {
  MarkAsNotSuitReason,
  MarkAsNotSuitOp,
  StrategyScopeOptionWhenMarkJobNotMatch,
  SalaryCalculateWay,
  SalaryType,
  JobDetailRegExpMatchLogic,
  JobSource,
  CombineRecommendJobFilterType,
  JobHireStatus,
} from './enums'

describe('enums', () => {
  it('MarkAsNotSuitReason', () => {
    expect(MarkAsNotSuitReason.UNKNOWN).toBe(0)
    expect(MarkAsNotSuitReason.BOSS_INACTIVE).toBe(1)
    expect(MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON).toBe(2)
    expect(MarkAsNotSuitReason.JOB_NOT_SUIT).toBe(3)
    expect(MarkAsNotSuitReason.JOB_CITY_NOT_SUIT).toBe(4)
    expect(MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT).toBe(5)
    expect(MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT).toBe(6)
    expect(MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT).toBe(7)
    // reverse mapping present for numeric enum
    expect(MarkAsNotSuitReason[0]).toBe('UNKNOWN')
    expect(MarkAsNotSuitReason[7]).toBe('COMPANY_NAME_NOT_SUIT')
  })

  it('MarkAsNotSuitOp', () => {
    expect(MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS).toBe(1)
    expect(MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL).toBe(2)
    expect(MarkAsNotSuitOp.NO_OP).toBe(3)
  })

  it('StrategyScopeOptionWhenMarkJobNotMatch', () => {
    expect(StrategyScopeOptionWhenMarkJobNotMatch.ALL_JOB).toBe(1)
    expect(StrategyScopeOptionWhenMarkJobNotMatch.ONLY_COMPANY_MATCHED_JOB).toBe(2)
  })

  it('SalaryCalculateWay', () => {
    expect(SalaryCalculateWay.MONTH_SALARY).toBe(1)
    expect(SalaryCalculateWay.ANNUAL_PACKAGE).toBe(2)
  })

  it('SalaryType', () => {
    expect(SalaryType.MONTH_K).toBe(1)
    expect(SalaryType.MONTH_YUAN).toBe(2)
    expect(SalaryType.WEEK_YUAN).toBe(3)
    expect(SalaryType.DAY_YUAN).toBe(4)
    expect(SalaryType.HOUR_YUAN).toBe(5)
  })

  it('JobDetailRegExpMatchLogic', () => {
    expect(JobDetailRegExpMatchLogic.EVERY).toBe(1)
    expect(JobDetailRegExpMatchLogic.SOME).toBe(2)
  })

  it('JobSource', () => {
    expect(JobSource.expect).toBe(1)
    expect(JobSource.recommend).toBe(2)
    expect(JobSource.search).toBe(3)
  })

  it('CombineRecommendJobFilterType', () => {
    expect(CombineRecommendJobFilterType.ANY_COMBINE).toBe(1)
    expect(CombineRecommendJobFilterType.STATIC_COMBINE).toBe(2)
  })

  it('JobHireStatus', () => {
    expect(JobHireStatus.HIRING).toBe(1)
    expect(JobHireStatus.CLOSED).toBe(2)
    expect(JobHireStatus.DELETED).toBe(3)
  })
})
