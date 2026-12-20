import { describe, it, expect } from 'vitest'
import {
  applyLegacyCommonConfig,
  getEnabledCommonConfigGroups,
  isCommonConfigCompaniesEnabled,
  normalizeCommonConfigCompanies
} from './common-job-condition-migration.mjs'

const shared = {
  expectCityList: ['北京', '上海'],
  expectSalaryCalculateWay: 2,
  expectSalaryLow: 30,
  expectSalaryHigh: 50,
  jobDetailRegExpMatchLogic: 2,
  expectJobNameRegExpStr: 'Java',
  expectJobTypeRegExpStr: '后端开发',
  expectJobDescRegExpStr: '微服务',
  blockCompanyNameRegExpStr: '外包',
  expectCompanies: [' 公司A ', '公司B', '', 42]
}

describe('applyLegacyCommonConfig', () => {
  it('按勾选字段组把共享值合并到新的 boss 配置，不修改入参', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: {
        city: true,
        salary: true,
        jobDetail: true,
        blockCompanyNameRegExpStr: true,
        expectCompanies: true
      },
      expectCityList: ['旧城市'],
      expectSalaryLow: 10,
      expectJobNameRegExpStr: '旧正则',
      blockCompanyNameRegExpStr: '旧屏蔽'
    }
    const resolved = applyLegacyCommonConfig(bossConfig, shared)

    expect(resolved.groups).toEqual([
      'city',
      'salary',
      'jobDetail',
      'blockCompanyNameRegExpStr'
    ])
    expect(resolved.useCommonCompanies).toBe(true)
    expect(resolved.bossConfig.expectCompanies).toEqual(['公司A', '公司B'])
    expect(resolved.bossConfig.expectCityList).toEqual(['北京', '上海'])
    expect(resolved.bossConfig.expectSalaryCalculateWay).toBe(2)
    expect(resolved.bossConfig.expectSalaryLow).toBe(30)
    expect(resolved.bossConfig.expectSalaryHigh).toBe(50)
    expect(resolved.bossConfig.jobDetailRegExpMatchLogic).toBe(2)
    expect(resolved.bossConfig.expectJobNameRegExpStr).toBe('Java')
    expect(resolved.bossConfig.expectJobTypeRegExpStr).toBe('后端开发')
    expect(resolved.bossConfig.expectJobDescRegExpStr).toBe('微服务')
    expect(resolved.bossConfig.blockCompanyNameRegExpStr).toBe('外包')

    // 保留开关（UI 用它判断是否还要在保存时完成迁移）
    expect(resolved.bossConfig.fieldsForUseCommonConfig).toEqual(
      bossConfig.fieldsForUseCommonConfig
    )
    // 入参不被修改
    expect(bossConfig.expectCityList).toEqual(['旧城市'])
    expect(bossConfig.expectSalaryLow).toBe(10)
  })

  it('只处理勾选字段组，未勾选字段保持原值', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: { salary: true },
      expectCityList: ['旧城市'],
      expectJobNameRegExpStr: '旧正则',
      blockCompanyNameRegExpStr: '旧屏蔽'
    }
    const resolved = applyLegacyCommonConfig(bossConfig, shared)
    expect(resolved.bossConfig.expectSalaryLow).toBe(30)
    expect(resolved.bossConfig.expectCityList).toEqual(['旧城市'])
    expect(resolved.bossConfig.expectJobNameRegExpStr).toBe('旧正则')
    expect(resolved.bossConfig.blockCompanyNameRegExpStr).toBe('旧屏蔽')
    expect(resolved.companiesApplied).toBe(false)
  })

  it('共享文件不可用时不做任何覆盖，公司名单返回 null', () => {
    const bossConfig = {
      fieldsForUseCommonConfig: { city: true, expectCompanies: true },
      expectCityList: ['旧城市']
    }
    const resolved = applyLegacyCommonConfig(bossConfig, null)
    expect(resolved.applied).toBe(false)
    expect(resolved.bossConfig.expectCityList).toEqual(['旧城市'])
    expect(resolved.bossConfig).not.toHaveProperty('expectCompanies')
  })

  it('共享配置缺少某字段时用运行时默认值补齐', () => {
    const resolved = applyLegacyCommonConfig(
      { fieldsForUseCommonConfig: { salary: true, jobDetail: true } },
      {}
    )
    expect(resolved.bossConfig.expectSalaryCalculateWay).toBe(1)
    expect(resolved.bossConfig.expectSalaryLow).toBeNull()
    expect(resolved.bossConfig.expectSalaryHigh).toBeNull()
    expect(resolved.bossConfig.jobDetailRegExpMatchLogic).toBe(1)
    expect(resolved.bossConfig.expectJobNameRegExpStr).toBe('')
    expect(resolved.bossConfig.expectJobTypeRegExpStr).toBe('')
    expect(resolved.bossConfig.expectJobDescRegExpStr).toBe('')
  })
})

describe('开关解析', () => {
  it('非对象开关视为没有勾选', () => {
    expect(getEnabledCommonConfigGroups(null)).toEqual([])
    expect(getEnabledCommonConfigGroups(true)).toEqual([])
    expect(isCommonConfigCompaniesEnabled(null)).toBe(false)
  })

  it('公司名单规范化为去空白、去空值、只留字符串', () => {
    expect(normalizeCommonConfigCompanies(shared)).toEqual(['公司A', '公司B'])
    expect(normalizeCommonConfigCompanies({})).toEqual([])
  })
})
