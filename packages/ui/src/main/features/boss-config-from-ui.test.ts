import { describe, it, expect, vi } from 'vitest'

vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  ensureConfigFileExist: vi.fn(),
  // 主配置页保存会读旧配置并合并；OOBE 的整体覆盖若误走合并路径，这些旧值就会泄漏。
  readConfigFile: vi.fn(() => ({
    configVersion: 1,
    expectCompanies: ['旧公司'],
    expectCityList: ['旧城市'],
    expectJobNameRegExpStr: '旧名称',
    expectJobDescRegExpStr: '旧描述',
    jobFilterLlmPrompt: '旧 Prompt',
    jobNotActiveStrategy: 3,
    markAsNotActiveSelectedTimeRange: 3,
    jobSourceList: [{ type: 'search', enabled: true }]
  })),
  readLegacyTargetCompanyListFile: vi.fn(() => [])
}))

import {
  buildBossConfigFromPayload,
  buildCompleteBossConfigFromPayload
} from './boss-config-from-ui'
import { normalizeAllowedSalaryTypes } from '@geekgeekrun/geek-auto-start-chat-with-boss/salary-filter.mjs'

describe('buildBossConfigFromPayload · 多计薪方式', () => {
  it('保存计薪方式白名单与四组元区间，且不递增 configVersion', () => {
    const result = buildBossConfigFromPayload({
      expectSalaryTypeList: ['1', '4'],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000,
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200,
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    })

    expect(result.expectSalaryTypeList).toEqual([1, 4])
    expect(result.expectSalaryMonthYuanLow).toBe(10000)
    expect(result.expectSalaryMonthYuanHigh).toBe(15000)
    expect(result.expectSalaryWeekYuanLow).toBe(1000)
    expect(result.expectSalaryWeekYuanHigh).toBe(1200)
    expect(result.expectSalaryDayYuanLow).toBe(1000)
    expect(result.expectSalaryDayYuanHigh).toBe(1200)
    expect(result.expectSalaryHourYuanLow).toBe(100)
    expect(result.expectSalaryHourYuanHigh).toBe(500)
    expect(result.configVersion).toBe(1)
  })

  it('旧配置缺少新字段时不写默认值，由读取层按 [1] 兼容', () => {
    const result = buildBossConfigFromPayload({ expectCityList: ['北京'] })
    expect(result).not.toHaveProperty('expectSalaryTypeList')
    expect(result).not.toHaveProperty('expectSalaryMonthYuanLow')
    expect(normalizeAllowedSalaryTypes(result.expectSalaryTypeList)).toEqual([1])
  })

  it('显式空白名单会被保存，交给运行前校验拦截', () => {
    const result = buildBossConfigFromPayload({ expectSalaryTypeList: [] })
    expect(result.expectSalaryTypeList).toEqual([])
  })
})

describe('buildCompleteBossConfigFromPayload · OOBE 整体覆盖', () => {
  it('不读取旧配置：向导没出现的字段全部回模板默认值', () => {
    const result = buildCompleteBossConfigFromPayload({
      expectCityList: ['杭州'],
      expectWorkExpList: ['1-3年'],
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: null,
      jobFilterMatchType: 'regex'
    })

    expect(result.expectCityList).toEqual(['杭州'])
    expect(result.expectWorkExpList).toEqual(['1-3年'])
    expect(result.expectSalaryTypeList).toEqual([1])
    expect(result.expectSalaryLow).toBe(20)
    expect(result.expectSalaryHigh).toBeNull()
    // 主配置页读取旧配置时会保留的字段，这里必须回到模板默认。
    expect(result.expectCompanies).toEqual([])
    expect(result.expectCityList).toEqual(['杭州'])
    expect(result.expectJobNameRegExpStr).toBe('')
    expect(result.expectJobDescRegExpStr).toBe('')
    expect(result.jobNotActiveStrategy).toBe(1)
    expect(result.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(result.jobFilterLlmPrompt).toBe('')
    expect(result.jobSourceList).toEqual([{ type: 'expect', enabled: true }])
    expect(result.configVersion).toBe(1)
    // 组合推荐遍历方式不在向导中管理：新用户默认固定组合，静态条件为空
    expect(result.combineRecommendJobFilterType).toBe(2)
    expect(result.staticCombineRecommendJobFilterConditions).toEqual([])
    // 列表分析批次不在向导中管理：随模板默认 15
    expect(result.jobFilterListBatchSize).toBe(15)
  })

  it('空字段按默认值落盘，而不是保留旧值', () => {
    const result = buildCompleteBossConfigFromPayload({
      expectSalaryTypeList: [],
      jobFilterMatchType: 'regex',
      jobFilterLlmPrompt: ''
    })
    expect(result.expectSalaryTypeList).toEqual([1])
    expect(result.expectCityList).toEqual([])
    expect(result.expectWorkExpList ?? []).toEqual([])
    expect(result.jobFilterMatchType).toBe('regex')
  })

  it('每次分析职位数：无效值回落 15，合法值原样落盘', () => {
    const valid = buildBossConfigFromPayload({ jobFilterListBatchSize: 10 }, {})
    expect(valid.jobFilterListBatchSize).toBe(10)
    for (const bad of [0, -2, 3.5, 'abc', null, undefined]) {
      const result = buildBossConfigFromPayload({ jobFilterListBatchSize: bad }, {})
      expect(result.jobFilterListBatchSize).toBe(15)
    }
  })

  it('选择 AI 匹配但没有 Prompt 时回落到字符串/正则', () => {
    const result = buildCompleteBossConfigFromPayload({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '   '
    })
    expect(result.jobFilterMatchType).toBe('regex')
    expect(result.jobFilterLlmPrompt).toBe('')
  })

  it('AI 匹配与 Prompt 都齐全时原样保存', () => {
    const result = buildCompleteBossConfigFromPayload({
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '只要前端岗位'
    })
    expect(result.jobFilterMatchType).toBe('ai')
    expect(result.jobFilterLlmPrompt).toBe('只要前端岗位')
  })
})

describe('buildBossConfigFromPayload · AI 匹配简历开关', () => {
  it('只有布尔 true 才写入开启', () => {
    expect(buildBossConfigFromPayload({ jobFilterUseResume: true }).jobFilterUseResume).toBe(true)
    expect(buildBossConfigFromPayload({ jobFilterUseResume: 'yes' }).jobFilterUseResume).toBe(false)
    expect(buildBossConfigFromPayload({ jobFilterUseResume: 1 }).jobFilterUseResume).toBe(false)
  })

  it('payload 未包含该字段时保持原配置不变', () => {
    expect(buildBossConfigFromPayload({})).not.toHaveProperty('jobFilterUseResume')
  })
})
