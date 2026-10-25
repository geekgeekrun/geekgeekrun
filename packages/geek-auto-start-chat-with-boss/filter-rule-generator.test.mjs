import { describe, expect, it } from 'vitest'
import {
  buildRuleGenerationMessages,
  describeRuleFields,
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

  it('规范化并按字段类型校验', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectJobNameRegExpStr: ' 前端 ',
      expectCityList: [' 北京 ', ''],
      expectSalaryLow: '20',
      unknown: 'ignore'
    })
    expect(fields).toEqual({
      expectJobNameRegExpStr: '前端',
      expectCityList: ['北京'],
      expectSalaryLow: 20
    })
    expect(errors).toEqual([])
  })

  it('非法正则/类型被丢弃并报告错误', () => {
    const { fields, errors } = normalizeRuleGenerationResult({
      expectJobNameRegExpStr: '[',
      expectCityList: ['北京', 1],
      expectSalaryHigh: -1
    })
    expect(fields).toEqual({})
    expect(errors).toHaveLength(3)
  })

  it('预览字段保留顺序和可读值', () => {
    expect(
      describeRuleFields({ expectJobNameRegExpStr: '前端', expectCityList: ['北京', '上海'] })
    ).toEqual([
      { key: 'expectJobNameRegExpStr', label: '职位名称正则', value: '前端' },
      { key: 'expectCityList', label: '期望城市', value: '北京、上海' }
    ])
  })

  it('提示词要求严格 JSON 且禁止编造', () => {
    const messages = buildRuleGenerationMessages('北京前端，本科')
    expect(messages).toHaveLength(2)
    expect(messages[0].content).toContain('严格 JSON')
    expect(messages[0].content).toContain('不要编造')
    expect(messages[1].content).toContain('北京前端，本科')
  })
})
