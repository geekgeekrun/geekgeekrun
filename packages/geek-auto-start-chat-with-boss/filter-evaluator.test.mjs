import { describe, expect, it } from 'vitest'
import presetJobs from './filter-test-preset-jobs.json' assert { type: 'json' }
import { evaluateJobForRegexFilters } from './filter-evaluator.mjs'
import { isBossNotActive } from './boss-activeness.mjs'
import { isSalarySuit } from './salary-filter.mjs'
import { parseSalary } from '@geekgeekrun/sqlite-plugin/dist/utils/parser'

const baseConfig = {
  expectCityList: ['北京'],
  expectWorkExpList: ['3-5年'],
  expectDegreeList: ['本科'],
  expectCompanies: [],
  enableCompanyAllowList: true,
  blockCompanyNameRegExpStr: '外包',
  expectSalaryLow: 20,
  expectSalaryHigh: 35,
  expectSalaryCalculateWay: 1,
  expectJobNameRegExpStr: '前端',
  expectJobTypeRegExpStr: '开发',
  expectJobDescRegExpStr: 'Vue',
  jobDetailRegExpMatchLogic: 1,
  markAsNotActiveSelectedTimeRange: 5
}

function preset(id) {
  return presetJobs.find((it) => it.id === id)
}

function reasonCodes(result) {
  return result.reasons.map((it) => it.code)
}

/** 旧详情判断的逐字版，用于 fixture 等价性比对（不参与生产代码）。 */
function legacyReasonCodes(job, config) {
  const codes = []
  const company = String(job.companyName ?? job.brandName ?? '')
  if (config.blockCompanyNameRegExpStr?.trim?.()) {
    try {
      if (new RegExp(config.blockCompanyNameRegExpStr, 'im').test(company.toLowerCase())) {
        codes.push('COMPANY_BLOCKED')
      }
    } catch {}
  }
  if (config.expectCityList?.length && !config.expectCityList.includes(job.cityName)) {
    codes.push('CITY_MISMATCH')
  }
  if (config.expectWorkExpList?.length && !config.expectWorkExpList.includes(job.jobExperience)) {
    codes.push('WORK_EXP_MISMATCH')
  }
  if (config.expectDegreeList?.length && !config.expectDegreeList.includes(job.degreeName)) {
    codes.push('DEGREE_MISMATCH')
  }
  const regs = [
    [config.expectJobNameRegExpStr, job.jobName],
    [config.expectJobTypeRegExpStr, job.positionName],
    [config.expectJobDescRegExpStr, job.postDescription]
  ]
    .map(([pattern, text]) => {
      if (!pattern?.trim?.()) return null
      try {
        return new RegExp(pattern, 'im').test(String(text ?? '').replace(/\n/g, ''))
      } catch {
        return null
      }
    })
    .filter((it) => it !== null)
  if (regs.length) {
    const ok = config.jobDetailRegExpMatchLogic === 2 ? regs.some(Boolean) : regs.every(Boolean)
    if (!ok) codes.push('JOB_DETAIL_MISMATCH')
  }
  if (Number(config.expectSalaryLow) > 0 || Number(config.expectSalaryHigh) > 0) {
    const salary = parseSalary(job.salaryDesc)
    if (!isSalarySuit({
      jobSalary: salary,
      expectLow: config.expectSalaryLow,
      expectHigh: config.expectSalaryHigh,
      calculateWay: config.expectSalaryCalculateWay
    })) codes.push('SALARY_MISMATCH')
  }
  if (isBossNotActive(job.activeTimeDesc, config.markAsNotActiveSelectedTimeRange)) {
    codes.push('BOSS_INACTIVE')
  }
  return codes.sort()
}

describe('filter-evaluator', () => {
  it('完全匹配的预置职位没有原因', () => {
    const result = evaluateJobForRegexFilters({ job: preset('preset-match'), config: baseConfig })
    expect(result.matched).toBe(true)
    expect(result.reasons).toEqual([])
  })

  it('城市不符', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-city-mismatch'),
      config: baseConfig
    })
    expect(result.matched).toBe(false)
    expect(reasonCodes(result)).toContain('CITY_MISMATCH')
  })

  it('薪资不符', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-salary-mismatch'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('SALARY_MISMATCH')
  })

  it('经验不符', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-experience-mismatch'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('WORK_EXP_MISMATCH')
  })

  it('学历不符', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-degree-mismatch'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('DEGREE_MISMATCH')
  })

  it('公司命中屏蔽正则', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-company-blocked'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('COMPANY_BLOCKED')
  })

  it('职位描述不符', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-detail-mismatch'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('JOB_DETAIL_MISMATCH')
  })

  it('活跃度不足', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-inactive'),
      config: baseConfig
    })
    expect(reasonCodes(result)).toContain('BOSS_INACTIVE')
  })

  it('未配置的维度不参与判定', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-city-mismatch'),
      config: {}
    })
    expect(result.matched).toBe(true)
    expect(result.reasons).toEqual([])
  })

  it('岗位库缺字段时可跳过而不是误判', () => {
    const result = evaluateJobForRegexFilters({
      job: { companyName: '示例', jobName: '前端', positionName: '开发', description: 'Vue' },
      config: baseConfig,
      skipMissingFields: true
    })
    expect(result.reasons).toEqual([])
    expect(result.skipped.map((it) => it.code)).toEqual(
      expect.arrayContaining(['CITY_UNKNOWN', 'WORK_EXP_UNKNOWN', 'SALARY_UNKNOWN', 'ACTIVE_UNKNOWN'])
    )
  })

  it('未配置薪资筛选时不因空薪资报错', () => {
    const result = evaluateJobForRegexFilters({
      job: { companyName: '示例', jobName: '前端', positionName: '开发', description: 'Vue' },
      config: { expectJobNameRegExpStr: '前端' }
    })
    expect(result.matched).toBe(true)
  })

  it('非法正则不抛错，也不因此拦掉职位', () => {
    const result = evaluateJobForRegexFilters({
      job: preset('preset-match'),
      config: { blockCompanyNameRegExpStr: '[', expectJobDescRegExpStr: '[' }
    })
    expect(result.matched).toBe(true)
  })

  it('预置 fixture 与旧详情判断口径一致', () => {
    for (const job of presetJobs) {
      const expected = legacyReasonCodes(job, baseConfig)
      const actual = evaluateJobForRegexFilters({ job, config: baseConfig })
      expect(reasonCodes(actual).sort()).toEqual(expected)
    }
  })

  it('预置职位 fixture 覆盖所有需要的失败场景', () => {
    expect(presetJobs.map((it) => it.id)).toEqual(
      expect.arrayContaining([
        'preset-match',
        'preset-city-mismatch',
        'preset-salary-mismatch',
        'preset-experience-mismatch',
        'preset-company-blocked',
        'preset-detail-mismatch',
        'preset-inactive'
      ])
    )
  })
})
