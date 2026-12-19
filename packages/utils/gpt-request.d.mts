export declare function completes(
  config: {
    baseURL?: string
    apiKey?: string
    providerCompleteApiUrl?: string
    providerApiSecret?: string
    model?: string
    reasoningEffort?: string
    _extra?: Record<string, unknown>
  },
  messages: Array<{ role: string; content: string | Array<Record<string, unknown>> }>,
  options?: {
    maxTokens?: number
    temperature?: number
    reasoningEffort?: string
    signal?: AbortSignal
    purpose?: string
  }
): Promise<any>

export declare function completesStream(
  config: {
    baseURL?: string
    apiKey?: string
    providerCompleteApiUrl?: string
    providerApiSecret?: string
    model?: string
    reasoningEffort?: string
    _extra?: Record<string, unknown>
  },
  messages: Array<{ role: string; content: string | Array<Record<string, unknown>> }>,
  options?: { maxTokens?: number; temperature?: number; reasoningEffort?: string; purpose?: string },
  onDelta?: (delta: { type: 'reasoning' | 'content'; delta: string }) => void
): Promise<{ content: string; reasoning: string; finishReason: string | null }>

export declare function extractReasoningContent(completion: any): string
