import { describe, expect, it } from 'vitest'
import {
  NOT_SUIT_CONFIG_DEFAULTS,
  NOT_SUIT_CONFIG_FIELD_KEYS,
  NOT_SUIT_SCOPE_OPTIONS,
  NOT_SUIT_STRATEGY_OPTIONS,
  getNotSuitScopeOption,
  getNotSuitStrategyOption,
  isMarkStrategy,
  normalizeNotSuitConfig,
  pickNotSuitConfig
} from './not-suit-strategy-options.mjs'

describe('not-suit-strategy-options', () => {
  it('选项与配置页一致：三种处理方式、两种标注范围', () => {
    expect(NOT_SUIT_STRATEGY_OPTIONS.map((it) => it.value)).toEqual([1, 2, 3])
    expect(NOT_SUIT_STRATEGY_OPTIONS.map((it) => it.name)).toEqual([
      expect.stringContaining('在 BOSS 直聘上标记不合适'),
      expect.stringContaining('在本地数据库中标记不合适'),
      expect.stringContaining('仅在本次运行中记录不合适')
    ])
    expect(NOT_SUIT_SCOPE_OPTIONS.map((it) => it.name)).toEqual([
      '所有职位',
      '仅和“期望投递公司”匹配的职位'
    ])
    expect(getNotSuitStrategyOption(2)?.shortName).toBe('在本地标记不合适')
    expect(getNotSuitScopeOption(1)?.shortName).toBe('所有职位')
  })

  it('缺失/非法值回落到配置页默认值，合法值原样保留', () => {
    expect(normalizeNotSuitConfig()).toEqual(NOT_SUIT_CONFIG_DEFAULTS)
    expect(
      normalizeNotSuitConfig({
        jobNotMatchStrategy: 2,
        jobNotActiveStrategy: 9,
        expectCityNotMatchStrategy: '1',
        strategyScopeOptionWhenMarkJobCityNotMatch: 3
      })
    ).toMatchObject({
      jobNotMatchStrategy: 2,
      jobNotActiveStrategy: NOT_SUIT_CONFIG_DEFAULTS.jobNotActiveStrategy,
      expectCityNotMatchStrategy: 1,
      strategyScopeOptionWhenMarkJobCityNotMatch:
        NOT_SUIT_CONFIG_DEFAULTS.strategyScopeOptionWhenMarkJobCityNotMatch
    })
  })

  it('从表单提取当前配置', () => {
    const form = {
      jobNotMatchStrategy: 3,
      expectCityNotMatchStrategy: 2,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1,
      blockCompanyNameRegMatchStrategy: 1
    }
    expect(pickNotSuitConfig(form)).toMatchObject({
      jobNotMatchStrategy: 3,
      expectCityNotMatchStrategy: 2,
      strategyScopeOptionWhenMarkJobCityNotMatch: 1,
      blockCompanyNameRegMatchStrategy: 1
    })
    expect(Object.keys(pickNotSuitConfig({}))).toEqual([...NOT_SUIT_CONFIG_FIELD_KEYS])
  })

  it('isMarkStrategy 只认 BOSS/本地标记', () => {
    expect(isMarkStrategy(1)).toBe(true)
    expect(isMarkStrategy(2)).toBe(true)
    expect(isMarkStrategy(3)).toBe(false)
    expect(isMarkStrategy('1')).toBe(false)
  })
})
