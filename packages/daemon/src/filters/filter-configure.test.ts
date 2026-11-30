import { describe, it, expect } from 'vitest'
import { buildConfiguredBossConfig, normalizeRuleFieldsForBoss } from './filter-configure.js'

describe('normalizeRuleFieldsForBoss', () => {
  it('公司名单字符串 → 去空白后的数组', () => {
    const fields = normalizeRuleFieldsForBoss({
      expectCompanies: ' 甲公司, 乙公司，丙公司 \n 丁公司 ',
      expectCityList: ['杭州']
    })
    expect(fields.expectCompanies).toEqual(['甲公司', '乙公司', '丙公司', '丁公司'])
    expect(fields.expectCityList).toEqual(['杭州'])
  })

  it('空公司与缺省都归一为数组，避免把字符串写进 boss.json', () => {
    expect(normalizeRuleFieldsForBoss({ expectCompanies: '' }).expectCompanies).toEqual([])
    expect(normalizeRuleFieldsForBoss({}).expectCompanies).toBeUndefined()
    expect(normalizeRuleFieldsForBoss({ expectCompanies: null }).expectCompanies).toEqual([])
  })

  it('数组形式原样清洗', () => {
    expect(
      normalizeRuleFieldsForBoss({ expectCompanies: [' A ', '', 'B', 1] }).expectCompanies
    ).toEqual(['A', 'B'])
  })

  it('不改动其它字段', () => {
    const fields = normalizeRuleFieldsForBoss({
      expectCityList: ['上海'],
      expectSalaryLow: 20,
      expectJobNameRegExpStr: '前端'
    })
    expect(fields.expectCityList).toEqual(['上海'])
    expect(fields.expectSalaryLow).toBe(20)
    expect(fields.expectJobNameRegExpStr).toBe('前端')
  })
})

describe('buildConfiguredBossConfig', () => {
  const boss = { expectCityList: ['北京'], autoReminder: { rechatLimitDay: 21 } }

  it('AI 模式：只切匹配方式与 Prompt，保留原有字段', () => {
    const next = buildConfiguredBossConfig({
      bossConfig: boss,
      matchType: 'ai',
      prompt: '杭州 前端 25-40K'
    })
    expect(next.jobFilterMatchType).toBe('ai')
    expect(next.jobFilterLlmPrompt).toBe('杭州 前端 25-40K')
    expect(next.expectCityList).toEqual(['北京'])
    expect(next.autoReminder).toEqual({ rechatLimitDay: 21 })
  })

  it('正则模式：应用生成字段并切回 regex', () => {
    const next = buildConfiguredBossConfig({
      bossConfig: boss,
      matchType: 'regex',
      prompt: '杭州 前端',
      fields: { expectCityList: ['杭州'], expectJobNameRegExpStr: '前端', expectCompanies: '甲公司' }
    })
    expect(next.jobFilterMatchType).toBe('regex')
    expect(next.expectCityList).toEqual(['杭州'])
    expect(next.expectJobNameRegExpStr).toBe('前端')
    expect(next.expectCompanies).toEqual(['甲公司'])
    // 未被生成器覆盖的字段保持不变
    expect(next.autoReminder).toEqual({ rechatLimitDay: 21 })
  })

  it('boss.json 缺失或损坏时按空对象处理', () => {
    for (const value of [null, undefined, 'broken', []]) {
      const next = buildConfiguredBossConfig({
        bossConfig: value,
        matchType: 'ai',
        prompt: 'java'
      })
      expect(next.jobFilterLlmPrompt).toBe('java')
    }
  })
})
