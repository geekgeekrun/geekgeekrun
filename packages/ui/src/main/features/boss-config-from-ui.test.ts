import { describe, it, expect, vi } from 'vitest'

vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  ensureConfigFileExist: vi.fn(),
  readConfigFile: vi.fn(() => ({ configVersion: 1, expectCompanies: [] })),
  readLegacyTargetCompanyListFile: vi.fn(() => [])
}))

import { buildBossConfigFromPayload } from './boss-config-from-ui'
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
