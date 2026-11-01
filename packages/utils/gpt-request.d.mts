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
  messages: Array<{ role: string; content: string }>,
  options?: { maxTokens?: number; temperature?: number; reasoningEffort?: string }
): Promise<any>

export declare function extractReasoningContent(completion: any): string
