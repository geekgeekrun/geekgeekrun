import { describe, expect, it } from 'vitest'
import {
  RULE_FIELD_DEFAULTS,
  buildRuleGenerationMessages,
  describeRuleFields,
  normalizeJobTypeRegExpValue,
  normalizeRuleGenerationResult,
  parseRuleGenerationJson
} from './filter-rule-generator.mjs'

describe('filter-rule-generator', () => {
  it('解析裸 JSON 与 fenced JSON', () => {
    expect(parseRuleGenerationJson('{"a":1}')).toEqual({ a: 1 })
    expect(parseRuleGenerationJson('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseRuleGenerationJson('说明文字 {"a":1} 结束')).toEqual({ a: 1 })
  })

  it('非 JSON 抛错', () => {
    expect(() => parseRuleGenerationJson('not json')).toThrow('RULE_RESPONSE_NOT_JSON')
    expect(() => parseRuleGenerationJson('')).toThrow('EMPTY_RULE_RESPONSE')
  })

  it('规范化所有支持的字段', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectCompanies: [' 字节跳动 ', '美团', ''],
      blockCompanyNameRegExpStr: ' 外包 ',
      expectCityList: [' 北京 ', ''],
      expectSalaryLow: '20',
      expectSalaryHigh: 35,
      expectSalaryCalculateWay: '2',
      expectWorkExpList: ['3-5年'],
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: ' 前端 ',
      expectJobTypeRegExpStr: 'Java',
      expectJobDescRegExpStr: 'Vue',
      markAsNotActiveSelectedTimeRange: '3日内活跃',
      unknown: 'ignore'
    })
    expect(fields).toEqual({
      expectCompanies: '字节跳动,美团',
      blockCompanyNameRegExpStr: '外包',
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectSalaryCalculateWay: 2,
      expectWorkExpList: ['3-5年'],
      jobDetailRegExpMatchLogic: 2,
      expectJobNameRegExpStr: '前端',
      expectJobTypeRegExpStr: '^(?:Java)$',
      expectJobDescRegExpStr: 'Vue',
      markAsNotActiveSelectedTimeRange: 10
    })
    expect(errors).toEqual([])
  })

  it('缺失字段全部回落默认值', () => {
    const { fields, errors } = normalizeRuleGenerationResult({})
    expect(fields).toEqual(RULE_FIELD_DEFAULTS)
    expect(errors).toEqual([])
  })

  it('非法值回落默认值并报告错误', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectCompanies: 123,
      expectCityList: ['北京', 1],
      expectSalaryLow: -1,
      expectSalaryCalculateWay: 9,
      jobDetailRegExpMatchLogic: 9,
      markAsNotActiveSelectedTimeRange: -1,
      expectJobNameRegExpStr: '['
    })
    expect(fields).toEqual(RULE_FIELD_DEFAULTS)
    expect(errors).toHaveLength(7)
  })

  it('薪资/匹配逻辑/活跃度允许 0 或枚举值', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectSalaryCalculateWay: 1,
      jobDetailRegExpMatchLogic: 1,
      markAsNotActiveSelectedTimeRange: 0
    })
    expect(fields.expectSalaryCalculateWay).toBe(1)
    expect(fields.jobDetailRegExpMatchLogic).toBe(1)
    expect(fields.markAsNotActiveSelectedTimeRange).toBe(0)
    expect(errors).toEqual([])
  })

  it('预览字段保留顺序和可读值', () => {
    expect(
      describeRuleFields({ expectJobNameRegExpStr: '前端', expectCityList: ['北京', '上海'] })
    ).toEqual([
      { key: 'expectJobNameRegExpStr', label: '职位名称正则', value: '前端' },
      { key: 'expectCityList', label: '工作地', value: '北京、上海' }
    ])
    expect(
      describeRuleFields({
        expectSalaryCalculateWay: 2,
        jobDetailRegExpMatchLogic: 2,
        markAsNotActiveSelectedTimeRange: 0
      })
    ).toEqual([
      { key: 'expectSalaryCalculateWay', label: '薪资计算方式', value: '年包' },
      { key: 'jobDetailRegExpMatchLogic', label: '职位详情正则匹配逻辑', value: '任一匹配' },
      { key: 'markAsNotActiveSelectedTimeRange', label: '不活跃时间', value: '不筛选' }
    ])
  })

  it('活跃度使用项目表达并映射到滑块下标', () => {
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '本月活跃' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(7)
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '不筛选' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(0)
    expect(
      normalizeRuleGenerationResult({ markAsNotActiveSelectedTimeRange: '3日内活跃' }).fields
        .markAsNotActiveSelectedTimeRange
    ).toBe(10)
    const invalid = normalizeRuleGenerationResult({
      markAsNotActiveSelectedTimeRange: '很久以前活跃'
    })
    expect(invalid.fields.markAsNotActiveSelectedTimeRange).toBe(7)
    expect(invalid.errors).toHaveLength(1)
  })

  it('预览显示不活跃时间项目表达', () => {
    expect(
      describeRuleFields({ markAsNotActiveSelectedTimeRange: 7 })
    ).toEqual([{ key: 'markAsNotActiveSelectedTimeRange', label: '不活跃时间', value: '本月活跃' }])
  })

  it('职位类型正则收敛到 BOSS 枚举：精确叶子', () => {
    const result = normalizeJobTypeRegExpValue('Java')
    expect(result.pattern).toBe('^(?:Java)$')
    expect(result.names).toEqual(['Java'])
    expect(result.errors).toEqual([])

    const regExp = new RegExp(result.pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('JavaScript')).toBe(false)
  })

  it('职位类型正则收敛到 BOSS 枚举：二级分类展开全部子类型', () => {
    const result = normalizeJobTypeRegExpValue('后端开发')
    expect(result.errors).toEqual([])
    expect(result.names).toContain('后端开发')
    expect(result.names).toContain('Java')
    expect(result.names).toContain('Golang')
    expect(result.names).toContain('C/C++')

    const regExp = new RegExp(result.pattern, 'im')
    expect(regExp.test('Java')).toBe(true)
    expect(regExp.test('Golang')).toBe(true)
    expect(regExp.test('C/C++')).toBe(true)
    expect(regExp.test('前端开发工程师')).toBe(false)
  })

  it('职位类型正则支持锚点/分组/转义/顿号写法', () => {
    const cases = [
      '^(?:Java|C/C\\+\\+|Node\\.js)$',
      'Java|C/C\\+\\+|Node\\.js',
      'Java、C/C++、Node.js',
      'Java|C/C++,Node.js'
    ]
    for (const input of cases) {
      const result = normalizeJobTypeRegExpValue(input)
      expect(result.errors).toEqual([])
      expect(result.names).toEqual(expect.arrayContaining(['Java', 'C/C++', 'Node.js']))
      const regExp = new RegExp(result.pattern, 'im')
      expect(regExp.test('Java')).toBe(true)
      expect(regExp.test('C/C++')).toBe(true)
      expect(regExp.test('Node.js')).toBe(true)
    }
  })

  it('职位类型正则忽略非枚举名称并报告错误', () => {
    const partial = normalizeJobTypeRegExpValue('后端开发|不存在的职位')
    expect(partial.pattern).not.toBe('')
    expect(new RegExp(partial.pattern, 'im').test('Java')).toBe(true)
    expect(partial.errors).toHaveLength(1)
    expect(partial.errors[0]).toContain('不存在的职位')

    const allInvalid = normalizeJobTypeRegExpValue('Java 开发|乱七八糟')
    expect(allInvalid.pattern).toBe('')
    expect(allInvalid.names).toEqual([])
    expect(allInvalid.errors).toHaveLength(2)

    expect(normalizeJobTypeRegExpValue(123)).toEqual({
      pattern: '',
      names: [],
      errors: ['职位类型正则必须是字符串，已重置默认值']
    })
    expect(normalizeJobTypeRegExpValue('   ')).toEqual({ pattern: '', names: [], errors: [] })
    expect(normalizeJobTypeRegExpValue(['Java', 'Python']).names).toEqual(['Java', 'Python'])
  })

  it('生成结果里的职位类型字段走枚举校验', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectJobTypeRegExpStr: '后端开发'
    })
    expect(errors).toEqual([])
    expect(String(fields.expectJobTypeRegExpStr)).toBe(
      normalizeJobTypeRegExpValue('后端开发').pattern
    )
    expect(new RegExp(String(fields.expectJobTypeRegExpStr), 'im').test('Golang')).toBe(true)

    const invalid = normalizeRuleGenerationResult({
      expectJobTypeRegExpStr: 'Java|乱写'
    })
    expect(invalid.fields.expectJobTypeRegExpStr).toBe('^(?:Java)$')
    expect(invalid.errors).toHaveLength(1)
    expect(invalid.errors[0]).toContain('乱写')
  })

  it('提示词要求严格 JSON 且包含全部字段和默认值约定', () => {
    const messages = buildRuleGenerationMessages('北京前端，本科')
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('严格 JSON')
    expect(messages[0].content).toContain('不要编造')
    expect(messages[0].content).toContain('expectCompanies')
    expect(messages[0].content).toContain('markAsNotActiveSelectedTimeRange')
    expect(messages[0].content).toContain('系统会用默认值补齐')
    expect(messages[0].content).toContain('3日内活跃')
    expect(messages[0].content).toContain('BOSS 职位类型目录')
    expect(messages[0].content).toContain('后端开发')
    expect(messages[0].content).toContain('Java')
    expect(messages[1].content).toContain('北京前端，本科')
  })
})
