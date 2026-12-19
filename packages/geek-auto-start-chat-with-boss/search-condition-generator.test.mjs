import { describe, expect, it } from 'vitest'
import {
  buildSearchConditionGenerationMessages,
  normalizeSearchConditionsResult,
  parseAndNormalizeSearchConditions,
  pickSearchConditionFilterContext
} from './search-condition-generator.mjs'

describe('search-condition-generator', () => {
  it('只把筛选相关字段交给模型', () => {
    const context = pickSearchConditionFilterContext({
      expectCityList: ['杭州'],
      expectWorkExpList: ['3-5年'],
      jobSourceList: [{ type: 'expect', enabled: true }],
      staticCombineRecommendJobFilterConditions: [{ city: '杭州' }],
      __jobSourceList: []
    })
    expect(context).toEqual({
      expectCityList: ['杭州'],
      expectWorkExpList: ['3-5年']
    })
  })

  it('提示词包含来源协议与枚举 code，用户消息是筛选条件 JSON', () => {
    const messages = buildSearchConditionGenerationMessages({
      expectCityList: ['杭州'],
      expectJobNameRegExpStr: '前端',
      dingtalkRobotAccessToken: 'secret'
    })
    expect(messages).toHaveLength(2)
    expect(messages[0].role).toBe('system')
    expect(messages[0].content).toContain('jobSourceList')
    expect(messages[0].content).toContain('第一条必须是全空的空条件')
    expect(messages[0].content).toContain('每个城市至少要有一条对应条件')
    expect(messages[0].content).toContain('406=20-50K')
    expect(messages[0].content).toContain('105=3-5年')
    expect(messages[0].content).not.toContain('dingtalkRobotAccessToken')
    const user = JSON.parse(messages[1].content)
    expect(user.筛选条件).toEqual({
      expectCityList: ['杭州'],
      expectJobNameRegExpStr: '前端'
    })
  })

  it('规范化合法生成结果与关键词/来源去重', () => {
    const result = normalizeSearchConditionsResult({
      jobSourceList: [
        { type: 'expect', enabled: true },
        {
          type: 'search',
          enabled: true,
          children: [
            { type: 'search-kw', enabled: true, keyword: ' 前端 ' },
            { type: 'search-kw', enabled: true, keyword: '前端' },
            { type: 'search-kw', enabled: true, keyword: '' },
            { type: 'search-kw', enabled: true, keyword: 'React' }
          ]
        },
        { type: 'unknown', enabled: true },
        { type: 'recommend', enabled: false }
      ],
      staticCombineRecommendJobFilterConditions: [
        { city: '杭州市', salary: 406, experience: 105, degree: 203, scale: null },
        { city: '杭州', salary: 406, experience: 105, degree: 203 }
      ],
      combineRecommendJobFilterType: 1
    })
    expect(result.jobSourceList).toEqual([
      { type: 'expect', enabled: true },
      {
        type: 'search',
        enabled: true,
        children: [
          { type: 'search-kw', enabled: true, keyword: '前端' },
          { type: 'search-kw', enabled: true, keyword: 'React' }
        ]
      },
      { type: 'recommend', enabled: false }
    ])
    expect(result.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: null,
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '杭州',
        salary: 406,
        experience: 105,
        degree: 203,
        industry: null,
        scale: null
      }
    ])
    expect(result.combineRecommendJobFilterType).toBe(2)
    expect(result.errors).toContain('未知职位来源类型“unknown”，已忽略')
    expect(result.errors).toContain('搜索关键词“前端”重复，已忽略')
  })

  it('搜索来源没有有效关键词时强制禁用，全部禁用时回落到启用 expect', () => {
    const result = normalizeSearchConditionsResult({
      jobSourceList: [{ type: 'search', enabled: true, children: [{ keyword: '  ' }] }],
      staticCombineRecommendJobFilterConditions: []
    })
    const search = result.jobSourceList.find((it) => it.type === 'search')
    const expectItem = result.jobSourceList.find((it) => it.type === 'expect')
    expect(search.enabled).toBe(false)
    expect(search.children).toEqual([])
    expect(expectItem.enabled).toBe(true)
    expect(result.errors).toContain('启用的搜索来源没有有效关键词，已改为禁用')
    expect(result.errors).toContain('没有启用任何职位来源，已启用「根据设置的求职期望推荐的职位」')
  })

  it('组合条件丢弃非法城市与非法 code，保留合法字段并去重', () => {
    const result = normalizeSearchConditionsResult({
      jobSourceList: [{ type: 'expect', enabled: true }],
      staticCombineRecommendJobFilterConditions: [
        { city: '火星', salary: 999, experience: 'bad', degree: 203 },
        { city: '北京', salary: 405, experience: 104, industry: 100020, scale: 303 },
        { city: '北京', salary: 405, experience: 104, industry: 100020, scale: 303 },
        'oops'
      ]
    })
    expect(result.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: null,
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: null,
        salary: null,
        experience: null,
        degree: 203,
        industry: null,
        scale: null
      },
      {
        city: '北京',
        salary: 405,
        experience: 104,
        degree: null,
        industry: 100020,
        scale: 303
      }
    ])
    expect(result.errors.some((it) => it.includes('火星'))).toBe(true)
    expect(result.errors.some((it) => it.includes('薪资'))).toBe(true)
  })

  it('首条为空条件，每个期望城市至少一条，漏掉的城市补齐且非期望城市丢弃', () => {
    const result = normalizeSearchConditionsResult(
      {
        jobSourceList: [{ type: 'expect', enabled: true }],
        staticCombineRecommendJobFilterConditions: [
          {},
          { city: null, salary: null },
          { city: '杭州', salary: 405, experience: 104 },
          { city: '上海', salary: 406 },
          { city: '杭州', salary: 405, experience: 104 }
        ]
      },
      { filterForm: { expectCityList: ['杭州市', '北京'] } }
    )
    expect(result.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: null,
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '杭州',
        salary: 405,
        experience: 104,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: null,
        salary: 406,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      },
      {
        city: '北京',
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
    expect(result.errors.some((it) => it.includes('上海'))).toBe(true)
    expect(result.errors.some((it) => it.includes('期望城市'))).toBe(true)
  })

  it('没有期望城市且模型未返回条件时只保留一条空条件', () => {
    const result = normalizeSearchConditionsResult({
      jobSourceList: [{ type: 'expect', enabled: true }],
      staticCombineRecommendJobFilterConditions: [{}, { city: null }]
    })
    expect(result.staticCombineRecommendJobFilterConditions).toEqual([
      {
        city: null,
        salary: null,
        experience: null,
        degree: null,
        industry: null,
        scale: null
      }
    ])
  })

  it('解析裸 JSON / fenced JSON，空响应与非 JSON 抛固定错误', () => {
    const content = '```json\n{"jobSourceList":[{"type":"expect","enabled":true}],"staticCombineRecommendJobFilterConditions":[]}\n```'
    expect(parseAndNormalizeSearchConditions(content).jobSourceList[0]).toEqual({
      type: 'expect',
      enabled: true
    })
    expect(() => parseAndNormalizeSearchConditions('   ')).toThrow(
      'EMPTY_SEARCH_CONDITION_RESPONSE'
    )
    expect(() => parseAndNormalizeSearchConditions('not json')).toThrow(
      'SEARCH_CONDITION_RESPONSE_NOT_JSON'
    )
  })
})
