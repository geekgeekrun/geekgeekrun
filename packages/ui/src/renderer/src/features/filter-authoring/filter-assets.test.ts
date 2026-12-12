import { describe, expect, it } from 'vitest'
import { reactive } from 'vue'
import {
  FILTER_RULE_PROMPT_DRAFT_KEY,
  applyFilterRuleFields,
  hasFilterConditions,
  parseFilterAssetContent,
  pickFilterRuleFields,
  readFilterRulePromptDraft,
  toIpcPlain,
  writeFilterRulePromptDraft
} from './filter-assets'

describe('filter-assets 纯表单逻辑', () => {
  it('把计薪方式白名单与元制区间纳入 Prompt→正则的字段集合', () => {
    const form = {
      expectSalaryTypeList: [1, 4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    }
    expect(pickFilterRuleFields(form)).toEqual({
      expectSalaryTypeList: [1, 4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    })

    const target: Record<string, unknown> = {
      expectSalaryTypeList: [1, 4],
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200
    }
    const applied = applyFilterRuleFields(target, {
      expectSalaryTypeList: [5],
      expectSalaryDayYuanLow: null,
      expectSalaryDayYuanHigh: null
    })
    expect(applied).toEqual([
      'expectSalaryTypeList',
      'expectSalaryDayYuanLow',
      'expectSalaryDayYuanHigh'
    ])
    expect(target).toEqual({
      expectSalaryTypeList: [5],
      expectSalaryDayYuanLow: null,
      expectSalaryDayYuanHigh: null
    })
  })

  it('五种计薪方式字段都能被 Prompt→正则收集与回填', () => {
    const form = {
      expectSalaryTypeList: [1, 2, 3, 4, 5],
      expectSalaryMonthYuanLow: 10000,
      expectSalaryMonthYuanHigh: 15000,
      expectSalaryWeekYuanLow: 1000,
      expectSalaryWeekYuanHigh: 1200,
      expectSalaryDayYuanLow: 1000,
      expectSalaryDayYuanHigh: 1200,
      expectSalaryHourYuanLow: 100,
      expectSalaryHourYuanHigh: 500
    }
    expect(pickFilterRuleFields(form)).toEqual(form)
    const target: Record<string, unknown> = {}
    expect(applyFilterRuleFields(target, form).sort()).toEqual(Object.keys(form).sort())
    expect(target).toEqual(form)
  })

  it('只收集非空字段', () => {
    expect(
      pickFilterRuleFields({
        expectCityList: ['北京'],
        expectJobNameRegExpStr: '  ',
        expectSalaryLow: 20,
        expectJobDescRegExpStr: 'Vue'
      })
    ).toEqual({
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      expectJobDescRegExpStr: 'Vue'
    })
  })

  it('回填只覆盖 fields 里的键', () => {
    const form: Record<string, unknown> = {
      expectJobNameRegExpStr: '旧值',
      expectCityList: ['旧城市'],
      expectSalaryLow: 10
    }
    const applied = applyFilterRuleFields(form, {
      expectCityList: ['北京', '上海'],
      expectSalaryHigh: 30
    })
    expect(applied).toEqual(['expectCityList', 'expectSalaryHigh'])
    expect(form.expectJobNameRegExpStr).toBe('旧值')
    expect(form.expectCityList).toEqual(['北京', '上海'])
    expect(form.expectSalaryHigh).toBe(30)
  })

  it('不合适处理字段随快照保存与回填', () => {
    const form = {
      jobNotMatchStrategy: 1,
      jobNotActiveStrategy: 2,
      expectCityNotMatchStrategy: 3,
      strategyScopeOptionWhenMarkJobCityNotMatch: 2,
      blockCompanyNameRegMatchStrategy: 1
    }
    expect(pickFilterRuleFields(form)).toEqual(form)
    const target: Record<string, unknown> = {}
    applyFilterRuleFields(target, form)
    expect(target).toEqual(form)
  })

  it('reactive Proxy 可以转成 IPC 可克隆的普通对象', () => {
    const source = reactive({ a: { b: 1 }, list: ['x'] })
    const plain = toIpcPlain(source)
    expect(plain).toEqual({ a: { b: 1 }, list: ['x'] })
    expect(plain).not.toBe(source)
    expect(plain.a).not.toBe(source.a)
  })

  it('手动 Prompt 草稿可读写，key 固定', () => {
    localStorage.removeItem(FILTER_RULE_PROMPT_DRAFT_KEY)
    expect(readFilterRulePromptDraft()).toBe('')
    writeFilterRulePromptDraft('北京前端')
    expect(localStorage.getItem(FILTER_RULE_PROMPT_DRAFT_KEY)).toBe('北京前端')
    expect(readFilterRulePromptDraft()).toBe('北京前端')
    writeFilterRulePromptDraft('')
    expect(readFilterRulePromptDraft()).toBe('')
  })

  it('解析 Prompt 与正则资产', () => {
    expect(
      parseFilterAssetContent({
        id: '1',
        kind: 'prompt',
        content: '只看北京',
        createdAt: '',
        updatedAt: '',
        lastUsedAt: ''
      })
    ).toEqual({ prompt: '只看北京' })
    expect(
      parseFilterAssetContent({
        id: '2',
        kind: 'regex',
        content: { expectCityList: ['北京'] },
        createdAt: '',
        updatedAt: '',
        lastUsedAt: ''
      })
    ).toEqual({ expectCityList: ['北京'] })
  })
})

describe('hasFilterConditions', () => {
  const templateDefaults = {
    expectCompanies: [],
    expectCityList: [],
    expectWorkExpList: [],
    expectJobNameRegExpStr: '',
    expectJobTypeRegExpStr: '',
    expectJobDescRegExpStr: '',
    blockCompanyNameRegExpStr: '',
    expectSalaryTypeList: [1],
    expectSalaryLow: null,
    expectSalaryHigh: null,
    markAsNotActiveSelectedTimeRange: 7,
    jobNotMatchStrategy: 1,
    jobNotActiveStrategy: 1,
    expectCityNotMatchStrategy: 3,
    jobFilterLlmPrompt: ''
  }

  it('模板默认值与空配置不算筛选条件', () => {
    expect(hasFilterConditions(templateDefaults)).toBe(false)
    expect(hasFilterConditions({})).toBe(false)
    expect(hasFilterConditions(null)).toBe(false)
    expect(hasFilterConditions(undefined)).toBe(false)
  })

  it('城市、经验、公司任一非空即为条件', () => {
    expect(hasFilterConditions({ ...templateDefaults, expectCityList: ['北京'] })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectWorkExpList: ['1-3年'] })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectCompanies: ['某公司'] })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectCityList: [''] })).toBe(true)
  })

  it('职位正则与屏蔽公司正则非空即为条件', () => {
    expect(hasFilterConditions({ ...templateDefaults, expectJobNameRegExpStr: '前端' })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectJobTypeRegExpStr: '^(Java)$' })).toBe(
      true
    )
    expect(hasFilterConditions({ ...templateDefaults, expectJobDescRegExpStr: 'Vue' })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, blockCompanyNameRegExpStr: '外包' })).toBe(
      true
    )
    expect(hasFilterConditions({ ...templateDefaults, expectJobNameRegExpStr: '  ' })).toBe(false)
  })

  it('薪资下限/上限或非默认计薪方式即为条件', () => {
    expect(hasFilterConditions({ ...templateDefaults, expectSalaryLow: 20 })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectSalaryHourYuanHigh: 0 })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectSalaryLow: null })).toBe(false)
    expect(hasFilterConditions({ ...templateDefaults, expectSalaryTypeList: [2] })).toBe(true)
    expect(hasFilterConditions({ ...templateDefaults, expectSalaryTypeList: [1, 4] })).toBe(true)
  })

  it('活跃度只有偏离默认的「本月活跃」才算条件', () => {
    expect(hasFilterConditions({ ...templateDefaults, markAsNotActiveSelectedTimeRange: 3 })).toBe(
      true
    )
    expect(hasFilterConditions({ ...templateDefaults, markAsNotActiveSelectedTimeRange: 10 })).toBe(
      true
    )
    // 0 = 不筛选，7 = 模板默认
    expect(hasFilterConditions({ ...templateDefaults, markAsNotActiveSelectedTimeRange: 0 })).toBe(
      false
    )
    expect(hasFilterConditions({ ...templateDefaults, markAsNotActiveSelectedTimeRange: 7 })).toBe(
      false
    )
  })

  it('只有 Prompt 或只有策略字段不算正则筛选条件', () => {
    expect(hasFilterConditions({ ...templateDefaults, jobFilterLlmPrompt: '旧 Prompt' })).toBe(
      false
    )
    expect(
      hasFilterConditions({
        ...templateDefaults,
        jobNotActiveStrategy: 3,
        blockCompanyNameRegMatchStrategy: 1
      })
    ).toBe(false)
  })
})
