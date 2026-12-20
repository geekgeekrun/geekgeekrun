import { describe, expect, it } from 'vitest'
import { summarizeSearchConditionGeneration } from './search-condition-analytics'

describe('summarizeSearchConditionGeneration', () => {
  it('统计启用来源、搜索关键词、固定组合条件、规范化错误与推理标记', () => {
    expect(
      summarizeSearchConditionGeneration({
        jobSourceList: [
          { type: 'expect', enabled: true },
          {
            type: 'search',
            enabled: true,
            children: [
              { type: 'search-kw', enabled: true, keyword: '前端' },
              { type: 'search-kw', enabled: false, keyword: '后端' },
              { type: 'search-kw', enabled: true, keyword: '   ' }
            ]
          },
          { type: 'recommend', enabled: false },
          null
        ],
        staticCombineRecommendJobFilterConditions: [
          { city: null },
          { city: '杭州' }
        ],
        errors: ['城市不在列表', '未知来源'],
        reasoning: '先解析条件'
      })
    ).toEqual({
      job_source_enabled_count: 2,
      search_keyword_count: 2,
      static_condition_count: 2,
      error_count: 2,
      has_reasoning: true
    })
  })

  it('畸形或缺省输入返回零值而不是抛错', () => {
    expect(summarizeSearchConditionGeneration(null)).toEqual({
      job_source_enabled_count: 0,
      search_keyword_count: 0,
      static_condition_count: 0,
      error_count: 0,
      has_reasoning: false
    })
    expect(
      summarizeSearchConditionGeneration({
        jobSourceList: 'not-array',
        staticCombineRecommendJobFilterConditions: null,
        errors: {},
        reasoning: '   '
      })
    ).toEqual({
      job_source_enabled_count: 0,
      search_keyword_count: 0,
      static_condition_count: 0,
      error_count: 0,
      has_reasoning: false
    })
  })
})
