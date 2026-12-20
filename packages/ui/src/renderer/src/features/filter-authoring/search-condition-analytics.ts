/**
 * 搜索条件生成事件的参数摘要。
 *
 * 只返回计数/布尔，不包含搜索关键词、城市、职位来源内容或模型返回文本。
 */
export interface SearchConditionGenerationSummary {
  job_source_enabled_count: number
  search_keyword_count: number
  static_condition_count: number
  error_count: number
  has_reasoning: boolean
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function summarizeSearchConditionGeneration(result: unknown): SearchConditionGenerationSummary {
  const source = asRecord(result) ?? {}
  const jobSourceList = Array.isArray(source.jobSourceList) ? source.jobSourceList : []
  let jobSourceEnabledCount = 0
  let searchKeywordCount = 0
  for (const raw of jobSourceList) {
    const item = asRecord(raw)
    if (!item) continue
    if (item.enabled === true) jobSourceEnabledCount += 1
    if (item.type === 'search' && Array.isArray(item.children)) {
      for (const rawChild of item.children) {
        const child = asRecord(rawChild)
        if (!child) continue
        if (typeof child.keyword === 'string' && child.keyword.trim()) {
          searchKeywordCount += 1
        }
      }
    }
  }
  return {
    job_source_enabled_count: jobSourceEnabledCount,
    search_keyword_count: searchKeywordCount,
    static_condition_count: Array.isArray(source.staticCombineRecommendJobFilterConditions)
      ? source.staticCombineRecommendJobFilterConditions.length
      : 0,
    error_count: Array.isArray(source.errors) ? source.errors.length : 0,
    has_reasoning: typeof source.reasoning === 'string' && source.reasoning.trim().length > 0
  }
}
