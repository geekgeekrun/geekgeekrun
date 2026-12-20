export interface LlmConfig {
  enabled?: boolean
  providerCompleteApiUrl: string
  providerApiSecret: string
  model: string
  reasoningEffort?: string
  explanationMaxTokens?: number
  _extra?: Record<string, unknown>
}

export interface LlmJobDecision {
  status: 'match' | 'mismatch' | 'unknown'
  reasonType: string
  reason: string
  shouldMarkNotSuit: boolean
}

export class LlmJobFilterError extends Error {
  readonly code: 'LLM_UNAVAILABLE'
  constructor(message?: string, options?: { cause?: unknown })
}

export declare const LLM_LIST_REASON_TYPES: readonly string[]
export declare const LLM_DETAIL_REASON_TYPES: readonly string[]

export declare function hasUsableLlmConfig(list: unknown): boolean
export declare function pickUsableLlmConfig(list: unknown): LlmConfig | null
export declare const DEFAULT_JOB_FILTER_MAX_TOKENS: number
export declare function pickJobFilterMaxTokens(config?: {
  explanationMaxTokens?: unknown
}): number
export declare function toListJobView(job: Record<string, unknown>): Record<string, unknown>
export declare function toDetailJobView(job: Record<string, unknown>): Record<string, unknown>
export declare function buildListFilterMessages(opts: {
  prompt: string
  jobs: unknown[]
}): Array<{ role: string; content: string }>
export declare function buildDetailFilterMessages(opts: {
  prompt: string
  job: unknown
}): Array<{ role: string; content: string }>
export declare function parseLlmJson(content: unknown): unknown
export declare function normalizeListDecision(
  payload: unknown,
  count: number
): LlmJobDecision[]
export declare function normalizeDetailDecision(payload: unknown): LlmJobDecision
export declare function requestLlmJsonWithRetry(opts: {
  llmConfig: LlmConfig
  messages: Array<{ role: string; content: string }>
  retries?: number
  retryDelayMs?: number
  request?: (...args: unknown[]) => Promise<unknown>
  logger?: { error?: (...args: unknown[]) => void }
}): Promise<unknown>
export declare function classifyJobListWithLlm(opts: {
  llmConfig: LlmConfig
  prompt: string
  jobs: unknown[]
  request?: (...args: unknown[]) => Promise<unknown>
  retries?: number
  retryDelayMs?: number
}): Promise<LlmJobDecision[]>
export declare function classifyJobDetailWithLlm(opts: {
  llmConfig: LlmConfig
  prompt: string
  job: unknown
  request?: (...args: unknown[]) => Promise<unknown>
  retries?: number
  retryDelayMs?: number
}): Promise<LlmJobDecision>
export declare function listReasonTypeToHandlerKey(reasonType: string): string
export declare function detailReasonTypeToHandlerKey(reasonType: string): string
