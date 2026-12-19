export type ExplanationErrorCode =
  | 'llm_config_missing'
  | 'empty_explanation'
  | 'reasoning_only'
  | 'truncated'
  | 'unknown'

export type RulesGenerateErrorCode = 'llm_config_missing' | 'llm_error' | 'unknown'

/** 筛选条件解读失败归类；顺序必须具体在前，reasoning_only 也包含 EMPTY_EXPLANATION。 */
export function classifyExplanationError(err: unknown): ExplanationErrorCode {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!message.trim()) return 'unknown'
  if (message.includes('LLM_CONFIG_MISSING')) return 'llm_config_missing'
  if (message.includes('EMPTY_EXPLANATION_LENGTH')) return 'truncated'
  if (message.includes('EMPTY_EXPLANATION_REASONING_ONLY')) return 'reasoning_only'
  if (message.includes('EMPTY_EXPLANATION')) return 'empty_explanation'
  return 'unknown'
}

/** 配置缺失后重试失败的场景由调用方显式归类为 llm_config_missing。 */
export function classifyRulesGenerateError(err: unknown): RulesGenerateErrorCode {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  if (!message.trim()) return 'unknown'
  if (message.includes('LLM_CONFIG_MISSING')) return 'llm_config_missing'
  return 'llm_error'
}
