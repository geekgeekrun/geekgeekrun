import { describe, it, expect } from 'vitest'
import { summarizeStartupState } from './startup-state.js'

const summarize = (bossConfig: unknown, agreementAccepted = false) =>
  summarizeStartupState({ agreementAccepted, bossConfig })

describe('summarizeStartupState —— 空配置', () => {
  it('缺省值与配置页一致：默认月薪、未配置、无筛选', () => {
    const state = summarize({})
    expect(state.agreementAccepted).toBe(false)
    expect(state.llmConfigured).toBe(false)
    expect(state.filters.configured).toBe(false)
    expect(state.filters.matchType).toBe('regex')
    expect(state.filters.cities).toEqual([])
    expect(state.filters.experience).toEqual([])
    expect(state.filters.salary).toMatchObject({
      configured: false,
      types: [1],
      calculateWay: 1,
      unit: 'K/月',
      low: null,
      high: null,
      otherTypeRange: false
    })
    expect(state.filters.jobNameRegex).toBe('')
    expect(state.filters.promptConfigured).toBe(false)
    expect(state.filters.expectedCompanies).toEqual([])
    expect(state.filters.combineFilterConfigured).toBe(false)
  })

  it('非法输入按空对象处理，不抛错', () => {
    for (const value of [null, undefined, 'x', 42, []]) {
      expect(() => summarize(value)).not.toThrow()
      expect(summarize(value).filters.configured).toBe(false)
    }
  })

  it('agreementAccepted 与 llmConfigured 原样透传', () => {
    expect(summarize({}, true).agreementAccepted).toBe(true)
    expect(
      summarizeStartupState({ agreementAccepted: false, bossConfig: {}, llmConfigured: true })
        .llmConfigured
    ).toBe(true)
  })

  it('匹配方式来自 jobFilterMatchType：只有 ai 才算 AI，其余按 regex', () => {
    expect(summarize({ jobFilterMatchType: 'ai' }).filters.matchType).toBe('ai')
    expect(summarize({ jobFilterMatchType: 'regex' }).filters.matchType).toBe('regex')
    expect(summarize({ jobFilterMatchType: 'unknown' }).filters.matchType).toBe('regex')
  })
})

describe('summarizeStartupState —— 筛选条件', () => {
  it('城市与经验', () => {
    const state = summarize({ expectCityList: ['杭州', ' 上海 '], expectWorkExpList: ['3-5年'] })
    expect(state.filters.configured).toBe(true)
    expect(state.filters.cities).toEqual(['杭州', '上海'])
    expect(state.filters.experience).toEqual(['3-5年'])
  })

  it('月薪区间（类型 1）', () => {
    const state = summarize({
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectSalaryHigh: 40
    })
    expect(state.filters.configured).toBe(true)
    expect(state.filters.salary).toMatchObject({
      configured: true,
      types: [1],
      calculateWay: 1,
      unit: 'K/月',
      low: 20,
      high: 40
    })
  })

  it('年包（calculateWay=2）单位是万元/年', () => {
    const state = summarize({
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 60
    })
    expect(state.filters.salary.unit).toBe('万元/年')
    expect(state.filters.salary.low).toBe(30)
  })

  it('其它计薪方式的区间计入配置，但 low/high 只表达类型 1', () => {
    const state = summarize({ expectSalaryMonthYuanLow: 10000, expectSalaryMonthYuanHigh: 20000 })
    expect(state.filters.configured).toBe(true)
    expect(state.filters.salary.configured).toBe(true)
    expect(state.filters.salary.otherTypeRange).toBe(true)
    expect(state.filters.salary.low).toBeNull()
    expect(state.filters.salary.high).toBeNull()
  })

  it('薪资为 0 / 负数 / 非数字不算已配置', () => {
    const state = summarize({ expectSalaryLow: 0, expectSalaryHigh: -1, expectSalaryMonthYuanLow: 'x' })
    expect(state.filters.salary.configured).toBe(false)
  })

  it('职位三正则任一非空即已配置', () => {
    for (const key of ['expectJobNameRegExpStr', 'expectJobTypeRegExpStr', 'expectJobDescRegExpStr']) {
      const state = summarize({ [key]: 'Java' })
      expect(state.filters.configured, key).toBe(true)
    }
  })

  it('AI Prompt、排除公司、期望公司、组合筛选分别计入配置', () => {
    expect(summarize({ jobFilterLlmPrompt: '只投后端' }).filters.configured).toBe(true)
    expect(summarize({ blockCompanyNameRegExpStr: '外包' }).filters.configured).toBe(true)
    expect(summarize({ expectCompanies: ['某某科技'] }).filters.configured).toBe(true)
    expect(
      summarize({ anyCombineRecommendJobFilter: { cityList: ['杭州'], salaryList: [] } }).filters
        .configured
    ).toBe(true)
    expect(
      summarize({ staticCombineRecommendJobFilterConditions: [{ cityList: ['杭州'] }] }).filters
        .configured
    ).toBe(true)
  })

  it('空白字符串不当作条件', () => {
    const state = summarize({
      expectJobNameRegExpStr: '   ',
      jobFilterLlmPrompt: '',
      blockCompanyNameRegExpStr: '\n'
    })
    expect(state.filters.configured).toBe(false)
  })

  it('Prompt 只返回是否配置，不返回正文', () => {
    const state = summarize({ jobFilterLlmPrompt: '这是一段很长的提示词' })
    expect(state.filters.promptConfigured).toBe(true)
    expect(JSON.stringify(state)).not.toContain('这是一段很长的提示词')
  })

  it('非法计薪方式回退到默认月薪', () => {
    const state = summarize({ expectSalaryTypeList: [99, 'x', null] })
    expect(state.filters.salary.types).toEqual([1])
  })
})
