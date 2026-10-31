import { describe, expect, it } from 'vitest'
import { describeGeneratedRuleFields } from './filter-rule-preview'

function valueOf(fields: Record<string, unknown>, key: string) {
  return describeGeneratedRuleFields(fields).find((entry) => entry.key === key)?.value
}

describe('describeGeneratedRuleFields', () => {
  it('月薪的薪资上下限带 K 单位', () => {
    const fields = {
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 100,
      expectSalaryHigh: null
    }
    expect(valueOf(fields, 'expectSalaryLow')).toBe('100K')
    expect(valueOf(fields, 'expectSalaryHigh')).toBe('未设置')
  })

  it('年包的薪资上下限带万单位', () => {
    const fields = {
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 30,
      expectSalaryHigh: 50.5
    }
    expect(valueOf(fields, 'expectSalaryLow')).toBe('30万')
    expect(valueOf(fields, 'expectSalaryHigh')).toBe('50.5万')
  })

  it('计算方式缺失时按月薪单位展示', () => {
    expect(valueOf({ expectSalaryLow: 20 }, 'expectSalaryLow')).toBe('20K')
  })

  it('公司字段为空时说明无法生成的原因', () => {
    const fields = { expectCompanies: '', blockCompanyNameRegExpStr: '' }
    expect(valueOf(fields, 'expectCompanies')).toBe(
      '未生成（暂无可用的公司数据，请手动填写）'
    )
    expect(valueOf(fields, 'blockCompanyNameRegExpStr')).toBe(
      '未生成（暂无可用的公司数据，请手动填写）'
    )
  })

  it('其余字段的展示不变', () => {
    const fields = {
      expectCityList: ['北京', '上海'],
      expectWorkExpList: [],
      jobDetailRegExpMatchLogic: 2,
      markAsNotActiveSelectedTimeRange: 7,
      expectJobNameRegExpStr: 'Java'
    }
    expect(valueOf(fields, 'expectCityList')).toBe('北京、上海')
    expect(valueOf(fields, 'expectWorkExpList')).toBe('未设置')
    expect(valueOf(fields, 'jobDetailRegExpMatchLogic')).toBe('任一匹配')
    expect(valueOf(fields, 'markAsNotActiveSelectedTimeRange')).toBe('本月活跃')
    expect(valueOf(fields, 'expectJobNameRegExpStr')).toBe('Java')
  })
})
