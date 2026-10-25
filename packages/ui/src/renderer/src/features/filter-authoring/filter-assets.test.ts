import { describe, expect, it } from 'vitest'
import {
  applyFilterRuleFields,
  parseFilterAssetContent,
  pickFilterRuleFields
} from './filter-assets'

describe('filter-assets 纯表单逻辑', () => {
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
