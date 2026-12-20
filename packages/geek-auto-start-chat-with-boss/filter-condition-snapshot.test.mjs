import { describe, it, expect } from 'vitest'
import { buildFilterConditionSnapshot } from './filter-condition-snapshot.mjs'

const baseInput = {
  jobFilterMatchType: 'ai',
  jobFilterLlmPrompt: '只看北京的前端',
  normalizedJobSource: [{ type: 'recommend' }],
  expectJobNameRegExpStr: '前端',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  expectJobRegExpStr: '',
  jobDetailRegExpMatchLogic: 1,
  jobNotMatchStrategy: 1,
  expectCityList: ['上海', '北京'],
  expectCityNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobCityNotMatch: 2,
  expectSalaryTypeList: [4, 1],
  expectSalaryLow: 20,
  expectSalaryHigh: 35,
  expectSalaryCalculateWay: 1,
  expectSalaryMonthYuanLow: 10000,
  expectSalaryMonthYuanHigh: 15000,
  expectSalaryWeekYuanLow: 1000,
  expectSalaryWeekYuanHigh: 1200,
  expectSalaryDayYuanLow: 1000,
  expectSalaryDayYuanHigh: 1200,
  expectSalaryHourYuanLow: 100,
  expectSalaryHourYuanHigh: 500,
  isSalaryFilterEnabled: true,
  expectSalaryNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkSalaryNotMatch: 2,
  expectWorkExpList: ['5-10年', '3-5年'],
  expectWorkExpNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobWorkExpNotMatch: 2,
  targetCompanyList: ['B 公司', 'A 公司'],
  enableCompanyAllowList: true,
  blockCompanyNameRegExpStr: '外包',
  blockCompanyNameRegMatchStrategy: 1,
  markAsNotActiveSelectedTimeRange: 7,
  activeTimeRangeText: '本月活跃',
  jobNotActiveStrategy: 1,
  combineRecommendJobFilterType: 1,
  anyCombineRecommendJobFilter: { a: 1 },
  staticCombineRecommendJobFilterConditions: [],
  isSkipEmptyConditionForCombineRecommendJobFilter: true
}

describe('buildFilterConditionSnapshot', () => {
  it('集合型数组排序，便于相同配置去重', () => {
    const snapshot = buildFilterConditionSnapshot(baseInput)
    expect(snapshot.city.values).toEqual(['上海', '北京'].sort())
    expect(snapshot.workExp.values).toEqual(['5-10年', '3-5年'].sort())
    expect(snapshot.company.allowList).toEqual(['B 公司', 'A 公司'].sort())
  })

  it('包含所有会参与筛选的字段，且不含易变值', () => {
    const snapshot = buildFilterConditionSnapshot(baseInput)
    expect(snapshot.schemaVersion).toBe(4)
    expect(snapshot).not.toHaveProperty('fieldsForUseCommonConfig')
    expect(snapshot.llmFilter).toEqual({
      matchType: 'ai',
      enabled: true,
      prompt: '只看北京的前端',
      useResume: false,
      resumeHash: ''
    })
    expect(snapshot.sources).toEqual([{ type: 'recommend' }])
    expect(snapshot.jobDetail).toMatchObject({
      nameRegExp: '前端',
      matchLogic: 1,
      notMatchStrategy: 1
    })
    expect(snapshot.salary).toMatchObject({
      allowedTypes: [1, 4],
      low: 20,
      high: 35,
      enabled: true,
      monthYuan: { low: 10000, high: 15000 },
      weekYuan: { low: 1000, high: 1200 },
      dayYuan: { low: 1000, high: 1200 },
      hourYuan: { low: 100, high: 500 }
    })
    expect(snapshot.active).toMatchObject({ rangeIndex: 7, rangeText: '本月活跃' })
    expect(snapshot.combine).toMatchObject({ type: 1, skipEmpty: true })
    // 易变值不应出现
    expect(JSON.stringify(snapshot)).not.toMatch(/capturedAt|timestamp|Date\(/)
  })

  it('使用简历时记录开关与哈希，不写简历正文', () => {
    const snapshot = buildFilterConditionSnapshot({
      ...baseInput,
      jobFilterUseResume: true,
      jobFilterResumeHash: 'hash-of-resume'
    })
    expect(snapshot.llmFilter).toMatchObject({
      useResume: true,
      resumeHash: 'hash-of-resume'
    })
    expect(JSON.stringify(snapshot)).not.toContain('张三')
  })

  it('简历哈希变化产生不同快照', () => {
    const withA = buildFilterConditionSnapshot({
      ...baseInput,
      jobFilterUseResume: true,
      jobFilterResumeHash: 'a'
    })
    const withB = buildFilterConditionSnapshot({
      ...baseInput,
      jobFilterUseResume: true,
      jobFilterResumeHash: 'b'
    })
    expect(JSON.stringify(withA)).not.toEqual(JSON.stringify(withB))
  })

  it('regex 模式下即使 Prompt 有内容也不启用 AI', () => {
    const snapshot = buildFilterConditionSnapshot({
      ...baseInput,
      jobFilterMatchType: 'regex'
    })
    expect(snapshot.llmFilter).toMatchObject({
      matchType: 'regex',
      enabled: false,
      prompt: '只看北京的前端'
    })
  })

  it('同一份输入每次生成相同结构（可安全用于内容 hash）', () => {
    expect(JSON.stringify(buildFilterConditionSnapshot(baseInput))).toBe(
      JSON.stringify(buildFilterConditionSnapshot({ ...baseInput }))
    )
  })
})
