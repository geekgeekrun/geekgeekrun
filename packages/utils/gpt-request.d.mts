export declare function completes(
  config: {
    baseURL?: string
    apiKey?: string
    model?: string
  },
  messages: Array<{ role: string; content: string }>,
  options?: { maxTokens?: number; temperature?: number }
): Promise<any>
