import { createAnalyticsClient } from './client.mjs'

let defaultClient = null
const runCounters = { llm_requests: 0, llm_cache_hits: 0 }

/** 由进程入口注册共享客户端，供工具层（如 gpt-request）复用同一 process_role/session。 */
export function setDefaultAnalyticsClient(client) {
  if (client) defaultClient = client
}

export function getDefaultAnalyticsClient() {
  if (defaultClient) return defaultClient
  const isWorker = Boolean(process.env.GEEKGEEKRUN_RUN_ID)
  defaultClient = createAnalyticsClient({
    processRole: isWorker ? 'worker' : 'ui'
  })
  return defaultClient
}

/** 进程级 LLM 调用计数（一个 worker 进程对应一次 run，用于 run_summary）。 */
export function recordLlmRequestStat({ cacheHit = false } = {}) {
  if (cacheHit) runCounters.llm_cache_hits += 1
  else runCounters.llm_requests += 1
}

export function getRunCounters() {
  return { ...runCounters }
}
