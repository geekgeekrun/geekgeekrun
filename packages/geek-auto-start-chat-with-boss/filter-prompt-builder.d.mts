export declare const PROMPT_PREMISE: string
export declare const EMPTY_PROMPT_DRAFT: string
export declare const WIZARD_EMPTY_PROMPT_DRAFT: string
export declare function formatSalaryText(
  low: unknown,
  high: unknown,
  calculateWay: number | undefined
): string
export declare function formatSalaryTypesSentence(form?: Record<string, unknown>): string
export declare function formatWorkExpYearsText(min: unknown, max: unknown): string
export declare function formatWizardWorkExpText(
  kind: unknown,
  min: unknown,
  max: unknown
): string
export declare function normalizeCompanyDescription(value: unknown): string
export declare function formatActiveRangeText(upperBound: unknown): string
export declare function normalizeRegexFormToPromptConditions(
  form?: Record<string, unknown>
): Record<string, unknown>
export declare function normalizeWizardToPromptConditions(
  conditions?: Record<string, unknown>
): Record<string, unknown>
export declare function renderPromptFromConditions(
  conditions?: Record<string, unknown>
): string
export declare function buildPromptDraftFromRegexForm(form?: Record<string, unknown>): string
export declare function buildPromptDraftFromWizard(conditions?: Record<string, unknown>): string
export declare function ensurePromptPremise(prompt: unknown): string
export declare const DEFAULT_POLISH_MAX_TOKENS: number
export declare function pickPolishMaxTokens(config?: {
  explanationMaxTokens?: unknown
}): number
export declare function buildPromptPolishMessages(params: {
  draft: string
  conditions?: Record<string, unknown>
}): Array<{ role: string; content: string }>
