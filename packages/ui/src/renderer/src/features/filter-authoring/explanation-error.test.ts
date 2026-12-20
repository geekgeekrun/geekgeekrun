import { describe, expect, it } from 'vitest'
import {
  classifyExplanationError,
  classifyRulesGenerateError,
  classifySearchConditionsGenerateError
} from './explanation-error'

describe('classifyExplanationError', () => {
  it('具体错误优先于通用 EMPTY_EXPLANATION', () => {
    expect(classifyExplanationError(new Error('LLM_CONFIG_MISSING'))).toBe('llm_config_missing')
    expect(classifyExplanationError(new Error('EMPTY_EXPLANATION_LENGTH'))).toBe('truncated')
    expect(
      classifyExplanationError(new Error('EMPTY_EXPLANATION_REASONING_ONLY'))
    ).toBe('reasoning_only')
    expect(classifyExplanationError(new Error('EMPTY_EXPLANATION'))).toBe('empty_explanation')
  })

  it('未知错误回落 unknown', () => {
    expect(classifyExplanationError(new Error('boom'))).toBe('unknown')
    expect(classifyExplanationError('')).toBe('unknown')
  })
})

describe('classifyRulesGenerateError', () => {
  it('区分缺少模型配置与其它模型错误', () => {
    expect(classifyRulesGenerateError(new Error('LLM_CONFIG_MISSING'))).toBe('llm_config_missing')
    expect(classifyRulesGenerateError(new Error('upstream 500'))).toBe('llm_error')
    expect(classifyRulesGenerateError(undefined)).toBe('unknown')
  })
})

describe('classifySearchConditionsGenerateError', () => {
  it('区分配置缺失、空响应、非法响应与其它模型错误', () => {
    expect(classifySearchConditionsGenerateError(new Error('LLM_CONFIG_MISSING'))).toBe(
      'llm_config_missing'
    )
    expect(
      classifySearchConditionsGenerateError(new Error('EMPTY_SEARCH_CONDITION_RESPONSE'))
    ).toBe('empty_response')
    expect(
      classifySearchConditionsGenerateError(new Error('SEARCH_CONDITION_RESPONSE_NOT_JSON'))
    ).toBe('invalid_response')
    expect(
      classifySearchConditionsGenerateError(new Error('SEARCH_CONDITIONS_PAYLOAD_NOT_OBJECT'))
    ).toBe('invalid_response')
    expect(
      classifySearchConditionsGenerateError(
        new Error('生成搜索条件失败（已重试 2 次）：EMPTY_SEARCH_CONDITION_RESPONSE')
      )
    ).toBe('empty_response')
    expect(classifySearchConditionsGenerateError(new Error('upstream 500'))).toBe('llm_error')
    expect(classifySearchConditionsGenerateError(undefined)).toBe('unknown')
  })
})
