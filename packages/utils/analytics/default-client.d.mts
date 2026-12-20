import type { AnalyticsClient } from './client.mjs'

export function setDefaultAnalyticsClient(client: AnalyticsClient | null): void
export function getDefaultAnalyticsClient(): AnalyticsClient
export function recordLlmRequestStat(options?: { cacheHit?: boolean }): void
export function getRunCounters(): { llm_requests: number; llm_cache_hits: number }
