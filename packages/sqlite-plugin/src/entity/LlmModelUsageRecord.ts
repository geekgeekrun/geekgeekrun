export class LlmModelUsageRecord {
  id: number;
  providerCompleteApiUrl: string
  model: string
  providerApiSecret: string
  modelHashId?: string
  completionTokens?: number;
  promptTokens?: number;
  promptCacheHitTokens?: number
  promptCacheMissTokens?: number
  totalTokens?: number;
  requestStartTime: Date
  requestEndTime?: Date
  hasError: boolean
  errorMessage: string
  requestScene?: number
}