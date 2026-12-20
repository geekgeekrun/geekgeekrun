import { describe, expect, it } from 'vitest'
import presetJobs from './filter-test-preset-jobs.json' assert { type: 'json' }
import { evaluateJobForRegexFilters } from './filter-evaluator.mjs'
import { isBossNotActive } from './boss-activeness.mjs'
import { matchesWorkExperience } from './work-exp-filter.mjs'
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
      if (new RegExp(config.blockCompanyNameRegExpStr, 'im').test(company)) {
        codes.push('COMPANY_BLOCKED')
      }
    } catch {}
  }
  if (config.expectCityList?.length && !config.expectCityList.includes(job.cityName)) {
    codes.push('CITY_MISMATCH')
  }
  if (config.expectWorkExpList?.length && !matchesWorkExperience(job.jobExperience, config.expectWorkExpList)) {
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

  it('薪资维度显式关闭（五种类型全选且无区间）时不因空薪资报错', () => {
    const result = evaluateJobForRegexFilters({
      job: { companyName: '示例', jobName: '前端', positionName: '开发', description: 'Vue' },
      config: {
        expectJobNameRegExpStr: '前端',
        expectSalaryTypeList: [1, 2, 3, 4, 5]
      }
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

/** master c4ebdb08 `testIfJobTitleOrDescriptionSuit` 的逐字版（仅把模块级配置改成参数）。 */
function legacyJobDetailSuit(jobInfo, patterns, matchLogic) {
  let isJobNameSuit = matchLogic === 2 ? false : true
  try {
    if (patterns.expectJobNameRegExpStr.trim()) {
      const regExp = new RegExp(patterns.expectJobNameRegExpStr, 'im')
      isJobNameSuit = regExp.test(jobInfo.jobName?.replace(/\n/g, '') ?? '')
    }
  } catch {}
  let isJobTypeSuit = matchLogic === 2 ? false : true
  try {
    if (patterns.expectJobTypeRegExpStr.trim()) {
      const regExp = new RegExp(patterns.expectJobTypeRegExpStr, 'im')
      isJobTypeSuit = regExp.test(jobInfo.positionName?.replace(/\n/g, '') ?? '')
    }
  } catch {}
  let isJobDescSuit = matchLogic === 2 ? false : true
  try {
    if (patterns.expectJobDescRegExpStr.trim()) {
      const regExp = new RegExp(patterns.expectJobDescRegExpStr, 'im')
      isJobDescSuit = regExp.test(jobInfo.postDescription?.replace(/\n/g, '') ?? '')
    }
  } catch {}
  return matchLogic === 2
    ? isJobNameSuit || isJobTypeSuit || isJobDescSuit
    : isJobNameSuit && isJobTypeSuit && isJobDescSuit
}

/** master c4ebdb08 详情页公司屏蔽的逐字版。 */
function legacyCompanyBlocked(companyName, pattern) {
  if (!pattern?.trim()) return false
  try {
    return new RegExp(pattern, 'im').test(companyName ?? '')
  } catch {
    return false
  }
}

describe('与 master c4ebdb08 的正则/字符串判定等价', () => {
  const regexJobs = [
    { id: 'plain', jobName: '前端开发', positionName: '前端工程师', postDescription: '熟悉 Vue3' },
    { id: 'newline', jobName: 'Java\n开发', positionName: '后端\n工程师', postDescription: 'Java\nSpring' },
    { id: 'empty', jobName: '', positionName: '', postDescription: '' }
  ]
  const patternSets = [
    { id: 'all-empty', name: '', type: '', desc: '' },
    { id: 'normal', name: '前端', type: '开发', desc: 'Vue' },
    { id: 'padded', name: ' 前端 ', type: '开发', desc: 'Vue' },
    { id: 'invalid-one', name: '[', type: '开发', desc: 'Vue' },
    { id: 'invalid-only', name: '[', type: '', desc: '' },
    { id: 'case', name: 'java', type: '后端', desc: 'spring' }
  ]

  it('职位名称/类型/描述逐例一致（含非法正则与 SOME/EVERY）', () => {
    for (const logic of [1, 2]) {
      for (const patterns of patternSets) {
        for (const job of regexJobs) {
          const expected = legacyJobDetailSuit(
            job,
            {
              expectJobNameRegExpStr: patterns.name,
              expectJobTypeRegExpStr: patterns.type,
              expectJobDescRegExpStr: patterns.desc
            },
            logic
          )
            ? []
            : ['JOB_DETAIL_MISMATCH']
          const actual = reasonCodes(
            evaluateJobForRegexFilters({
              job,
              config: {
                expectJobNameRegExpStr: patterns.name,
                expectJobTypeRegExpStr: patterns.type,
                expectJobDescRegExpStr: patterns.desc,
                jobDetailRegExpMatchLogic: logic,
                // 本用例只比对职位详情维度；全选计薪方式且不填区间 = 薪资维度不参与
                expectSalaryTypeList: [1, 2, 3, 4, 5]
              }
            })
          )
          expect(actual, `${patterns.id}/logic=${logic}/${job.id}`).toEqual(expected)
        }
      }
    }
  })

  it('公司屏蔽正则逐例一致（保留原文与首尾空白）', () => {
    const companies = ['ABC 外包公司', 'ABC 科技', 'ßeta', 'ẞETA', '腾讯', '']
    const patterns = ['外包', ' 外包 ', '[', 'abc', 'ß', '腾讯', '']
    for (const pattern of patterns) {
      for (const companyName of companies) {
        const expected = legacyCompanyBlocked(companyName, pattern) ? ['COMPANY_BLOCKED'] : []
        const actual = reasonCodes(
          evaluateJobForRegexFilters({
            job: { companyName },
            config: {
              blockCompanyNameRegExpStr: pattern,
              expectSalaryTypeList: [1, 2, 3, 4, 5]
            }
          })
        )
        expect(actual, `pattern=${JSON.stringify(pattern)}/company=${JSON.stringify(companyName)}`).toEqual(
          expected
        )
      }
    }
  })

  it('城市/经验的 includes 匹配逐例一致', () => {
    const cases = [
      { list: ['北京'], value: '北京' },
      { list: ['北京'], value: '上海' },
      { list: ['北京'], value: '' },
      { list: [], value: '北京' },
      { list: ['北京', '上海'], value: undefined }
    ]
    for (const { list, value } of cases) {
      const mismatch = Array.isArray(list) && list.length && !list.includes(value)
      expect(
        reasonCodes(
          evaluateJobForRegexFilters({
            job: { cityName: value },
            config: { expectCityList: list, expectSalaryTypeList: [1, 2, 3, 4, 5] }
          })
        )
      ).toEqual(mismatch ? ['CITY_MISMATCH'] : [])
      expect(
        reasonCodes(
          evaluateJobForRegexFilters({
            job: { jobExperience: value },
            config: { expectWorkExpList: list, expectSalaryTypeList: [1, 2, 3, 4, 5] }
          })
        )
      ).toEqual(mismatch ? ['WORK_EXP_MISMATCH'] : [])
    }
  })

  it('公司白名单的字符串匹配逐例一致', () => {
    const companies = ['ABC 科技', 'abc 科技', '', '腾讯']
    const lists = [['ABC'], ['abc'], ['腾讯'], []]
    for (const list of lists) {
      for (const companyName of companies) {
        const expected =
          list.length &&
          !list.some((name) => (companyName ?? '').toLowerCase().includes(name.toLowerCase()))
            ? ['COMPANY_NOT_ALLOWED']
            : []
        const actual = reasonCodes(
          evaluateJobForRegexFilters({
            job: { companyName },
            config: {
              expectCompanies: list,
              enableCompanyAllowList: list.length > 0,
              expectSalaryTypeList: [1, 2, 3, 4, 5]
            }
          })
        )
        expect(actual, `list=${JSON.stringify(list)}/company=${JSON.stringify(companyName)}`).toEqual(
          expected
        )
      }
    }
  })
})

describe('多计薪方式薪资判定', () => {
  const jobOf = (salaryDesc) => ({ jobName: '前端', positionName: '前端', postDescription: 'Vue', salaryDesc })

  it('类型 4 已勾选且区间相交时通过', () => {
    const result = evaluateJobForRegexFilters({
      job: jobOf('1000-1200元/天'),
      config: {
        expectSalaryTypeList: [4],
        expectSalaryDayYuanLow: 1000,
        expectSalaryDayYuanHigh: 1200
      }
    })
    expect(result.matched).toBe(true)
  })

  it('类型不在白名单时登记薪资不合适', () => {
    const result = evaluateJobForRegexFilters({
      job: jobOf('1000-1200元/天'),
      config: { expectSalaryTypeList: [1], expectSalaryLow: 10 }
    })
    expect(reasonCodes(result)).toContain('SALARY_MISMATCH')
  })

  it('五种类型全选且未填区间时薪资维度不参与', () => {
    const result = evaluateJobForRegexFilters({
      job: jobOf('1000-1200元/天'),
      config: { expectSalaryTypeList: [1, 2, 3, 4, 5] }
    })
    expect(result.matched).toBe(true)
  })
})

describe('工作经验特殊文案', () => {
  const jobOf = (jobExperience) => ({
    jobName: '前端',
    positionName: '前端',
    postDescription: 'Vue',
    jobExperience
  })
  const config = (expectWorkExpList) => ({
    expectWorkExpList,
    expectSalaryTypeList: [1, 2, 3, 4, 5]
  })

  it('在校生匹配 x天/周 x个月，不匹配在校/应届', () => {
    const inSchool = evaluateJobForRegexFilters({
      job: jobOf('4天/周 3个月'),
      config: config(['在校生'])
    })
    expect(inSchool.matched).toBe(true)

    const fresh = evaluateJobForRegexFilters({
      job: jobOf('在校/应届'),
      config: config(['在校生'])
    })
    expect(fresh.matched).toBe(false)
    expect(reasonCodes(fresh)).toContain('WORK_EXP_MISMATCH')
  })

  it('应届生匹配在校/应届，不匹配 x天/周 x个月', () => {
    const fresh = evaluateJobForRegexFilters({
      job: jobOf('在校/应届'),
      config: config(['应届生'])
    })
    expect(fresh.matched).toBe(true)

    const inSchool = evaluateJobForRegexFilters({
      job: jobOf('4天/周 3个月'),
      config: config(['应届生'])
    })
    expect(inSchool.matched).toBe(false)
    expect(reasonCodes(inSchool)).toContain('WORK_EXP_MISMATCH')
  })
})

describe('五种计薪方式在详情判定里的投递结果', () => {
  const CASES = [
    {
      type: 1,
      desc: '20-35K',
      range: { expectSalaryLow: 30, expectSalaryHigh: 40 },
      miss: { expectSalaryLow: 36, expectSalaryHigh: 50 }
    },
    {
      type: 2,
      desc: '10000-15000元/月',
      range: { expectSalaryMonthYuanLow: 12000, expectSalaryMonthYuanHigh: 20000 },
      miss: { expectSalaryMonthYuanLow: 15001, expectSalaryMonthYuanHigh: 30000 }
    },
    {
      type: 3,
      desc: '1000-1200元/周',
      range: { expectSalaryWeekYuanLow: 1100, expectSalaryWeekYuanHigh: 1500 },
      miss: { expectSalaryWeekYuanLow: 1201, expectSalaryWeekYuanHigh: 2000 }
    },
    {
      type: 4,
      desc: '1000-1200元/天',
      range: { expectSalaryDayYuanLow: 1100, expectSalaryDayYuanHigh: 1500 },
      miss: { expectSalaryDayYuanLow: 1201, expectSalaryDayYuanHigh: 2000 }
    },
    {
      type: 5,
      desc: '100-500元/时',
      range: { expectSalaryHourYuanLow: 300, expectSalaryHourYuanHigh: 800 },
      miss: { expectSalaryHourYuanLow: 501, expectSalaryHourYuanHigh: 1000 }
    }
  ]
  const jobOf = (salaryDesc) => ({
    jobName: '前端',
    positionName: '前端',
    postDescription: 'Vue',
    salaryDesc
  })

  it.each(CASES)('$desc：区间相交投递', ({ type, desc, range }) => {
    const result = evaluateJobForRegexFilters({
      job: jobOf(desc),
      config: { expectSalaryTypeList: [type], ...range }
    })
    expect(result.matched).toBe(true)
    expect(reasonCodes(result)).not.toContain('SALARY_MISMATCH')
  })

  it.each(CASES)('$desc：区间不相交不投并登记薪资不合适', ({ type, desc, miss }) => {
    const result = evaluateJobForRegexFilters({
      job: jobOf(desc),
      config: { expectSalaryTypeList: [type], ...miss }
    })
    expect(result.matched).toBe(false)
    expect(reasonCodes(result)).toContain('SALARY_MISMATCH')
  })

  it.each(CASES)('$desc：类型未勾选不投', ({ type, desc, range }) => {
    const otherType = type === 1 ? 2 : 1
    const result = evaluateJobForRegexFilters({
      job: jobOf(desc),
      config: { expectSalaryTypeList: [otherType], ...range }
    })
    expect(result.matched).toBe(false)
    expect(reasonCodes(result)).toContain('SALARY_MISMATCH')
  })

  it.each(CASES)('$desc：勾选但未填区间不设限', ({ type, desc }) => {
    const result = evaluateJobForRegexFilters({
      job: jobOf(desc),
      config: { expectSalaryTypeList: [type] }
    })
    expect(result.matched).toBe(true)
  })

  it('类型 1 年包口径按发薪月数折算后比较', () => {
    const matched = evaluateJobForRegexFilters({
      job: jobOf('10-20K·13薪'),
      config: {
        expectSalaryTypeList: [1],
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 26,
        expectSalaryHigh: 30
      }
    })
    expect(matched.matched).toBe(true)

    const mismatched = evaluateJobForRegexFilters({
      job: jobOf('10-20K·13薪'),
      config: {
        expectSalaryTypeList: [1],
        expectSalaryCalculateWay: 2,
        expectSalaryLow: 27,
        expectSalaryHigh: 30
      }
    })
    expect(mismatched.matched).toBe(false)
    expect(reasonCodes(mismatched)).toContain('SALARY_MISMATCH')
  })

})

describe('正则模式：多维度配置组合', () => {
  const baseJob = {
    companyName: '目标科技',
    jobName: '前端工程师',
    positionName: '前端开发工程师',
    postDescription: 'Vue3 微服务',
    cityName: '杭州',
    jobExperience: '3-5年',
    degreeName: '本科',
    salaryDesc: '20-35K',
    activeTimeDesc: '今日活跃'
  }
  const baseConfig = {
    expectCityList: ['杭州'],
    expectWorkExpList: ['3-5年'],
    expectCompanies: ['目标'],
    enableCompanyAllowList: true,
    blockCompanyNameRegExpStr: '外包',
    expectSalaryTypeList: [1],
    expectSalaryCalculateWay: 1,
    expectSalaryLow: 20,
    expectSalaryHigh: 35,
    expectJobNameRegExpStr: '前端',
    expectJobTypeRegExpStr: '前端开发',
    expectJobDescRegExpStr: 'Vue',
    jobDetailRegExpMatchLogic: 1,
    markAsNotActiveSelectedTimeRange: 5
  }

  it.each([
    ['全部命中', {}, {}, []],
    ['城市不匹配', { cityName: '北京' }, {}, ['CITY_MISMATCH']],
    ['经验不匹配', { jobExperience: '5-10年' }, {}, ['WORK_EXP_MISMATCH']],
    ['薪资区间不匹配', { salaryDesc: '10-15K' }, {}, ['SALARY_MISMATCH']],
    ['计薪类型不匹配', { salaryDesc: '1000-1200元/天' }, {}, ['SALARY_MISMATCH']],
    [
      '公司白名单+黑名单同时不匹配',
      { companyName: '外包公司' },
      {},
      ['COMPANY_BLOCKED', 'COMPANY_NOT_ALLOWED']
    ],
    ['职位名称不匹配（AND）', { jobName: 'Java工程师' }, {}, ['JOB_DETAIL_MISMATCH']],
    ['职位描述不匹配（AND）', { postDescription: 'Spring' }, {}, ['JOB_DETAIL_MISMATCH']],
    ['活跃度不匹配', { activeTimeDesc: '半年前活跃' }, {}, ['BOSS_INACTIVE']],
    [
      '城市+薪资+经验同时不匹配',
      { cityName: '北京', jobExperience: '5-10年', salaryDesc: '10-15K' },
      {},
      ['CITY_MISMATCH', 'SALARY_MISMATCH', 'WORK_EXP_MISMATCH']
    ],
    [
      'AND 改 OR：描述命中即可',
      { jobName: 'Java工程师', positionName: '后端开发工程师', postDescription: 'Vue3' },
      { jobDetailRegExpMatchLogic: 2 },
      []
    ],
    [
      'OR 仍全部不命中',
      { jobName: 'Java工程师', positionName: '后端开发工程师', postDescription: 'Spring' },
      { jobDetailRegExpMatchLogic: 2 },
      ['JOB_DETAIL_MISMATCH']
    ],
    [
      '关闭公司白名单后不因公司名拦截',
      { companyName: '其他公司' },
      { enableCompanyAllowList: false },
      []
    ]
  ])('%s', (_name, jobOverrides, configOverrides, expectedCodes) => {
    const result = evaluateJobForRegexFilters({
      job: { ...baseJob, ...jobOverrides },
      config: { ...baseConfig, ...configOverrides }
    })
    expect(reasonCodes(result).sort()).toEqual([...expectedCodes].sort())
    expect(result.matched).toBe(expectedCodes.length === 0)
  })
})
