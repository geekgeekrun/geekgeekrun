export declare const RULE_FIELD_LABELS: Record<string, string>
export declare const RULE_FIELD_UNAVAILABLE_REASONS: Record<string, string>
export declare const ACTIVE_TIME_RANGE_LABELS: readonly string[]
export declare const RULE_FIELD_DEFAULTS: Record<string, unknown>
export declare const WORK_EXP_OPTIONS: readonly string[]
export declare const BOSS_CITY_NAMES: readonly string[]
export declare const RULE_GENERATION_EXAMPLES: ReadonlyArray<{
  用户要求: string
  输出: Record<string, unknown>
}>
export declare function buildRuleGenerationMessages(
  prompt: string
): Array<{ role: string; content: string }>
export declare function parseRuleGenerationJson(content: unknown): unknown
export declare function normalizeRuleGenerationResult(
  payload: unknown,
  options?: { prompt?: string; types?: unknown }
): {
  fields: Record<string, unknown>
  errors: string[]
}
export declare function parseAndNormalizeRuleGeneration(
  content: unknown,
  options?: { prompt?: string; types?: unknown }
): {
  fields: Record<string, unknown>
  errors: string[]
}
export declare function normalizeJobTypeRegExpValue(value: unknown): {
  pattern: string
  names: string[]
  errors: string[]
}
export declare function describeRuleFields(
  fields?: Record<string, unknown>
): Array<{ key: string; label: string; value: string }>
