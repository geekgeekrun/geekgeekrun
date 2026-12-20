/**
 * 给 AI 职位筛选加上「先查缓存、未命中才请求模型」的两阶段包装。
 *
 * 抽成独立模块是为了能在不加载 Puppeteer 主脚本的前提下单测缓存命中、
 * 回写与失败降级；`index.mjs` 只负责在模拟运行时把它接进主循环。
 */
import {
  classifyJobDetailWithLlm,
  classifyJobListWithLlm
} from './llm-job-filter.mjs'
import { getDefaultAnalyticsClient, recordLlmRequestStat } from '@geekgeekrun/utils/analytics/default-client.mjs'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry,
  sha256Hex
} from './ai-filter-verification-cache.mjs'

/**
 * 列表阶段单次请求的职位上限。
 *
 * BOSS 一页通常 15 条，列表随下滚累积；一旦等待链路失效或用户手动滚了
 * 很多页，`pickUnanalyzedJobs` 可能一次给出几百条。把几百条塞进一次模型
 * 请求会让输出被 max_tokens 截断（推理模型的思考也占预算），表现为
 * 「缺少 match/mismatch/unknown 数组」或「没有可解析的 JSON」。
 *
 * 常量与归一化逻辑在无 Node 依赖的 `job-filter-batch-size.mjs`，这里
 * 重新导出以兼容既有 import 路径。
 */
export {
  DEFAULT_LLM_LIST_BATCH_SIZE,
  normalizeJobFilterListBatchSize
} from './job-filter-batch-size.mjs'
import {
  DEFAULT_LLM_LIST_BATCH_SIZE,
  normalizeJobFilterListBatchSize
} from './job-filter-batch-size.mjs'

export function splitIntoBatches(items, batchSize = DEFAULT_LLM_LIST_BATCH_SIZE) {
  const size = normalizeJobFilterListBatchSize(batchSize)
  const batches = []
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size))
  }
  return batches
}

function resumeHashOf(resumeMarkdown) {
  return typeof resumeMarkdown === 'string' && resumeMarkdown.trim()
    ? sha256Hex(resumeMarkdown.trim())
    : ''
}

function buildListEntry({ llmConfig, prompt, resumeHash, job }) {
  return buildVerificationCacheEntry({
    stage: 'list',
    llmConfig,
    prompt,
    resumeHash,
    encryptJobId: job.encryptJobId ?? job.encryptId ?? '',
    jobSnapshot: buildListVerificationJobSnapshot(job)
  })
}

function buildDetailEntry({ llmConfig, prompt, resumeHash, encryptJobId, job }) {
  return buildVerificationCacheEntry({
    stage: 'detail',
    llmConfig,
    prompt,
    resumeHash,
    encryptJobId: encryptJobId ?? job.encryptJobId ?? job.encryptId ?? '',
    jobSnapshot: buildDetailVerificationJobSnapshot(job)
  })
}

async function readCached(cacheClient, entries, logger) {
  try {
    return await cacheClient.getMany(entries)
  } catch (err) {
    logger?.warn?.(
      `[llm-job-filter] 缓存读取失败，按未命中处理：${err instanceof Error ? err.message : err}`
    )
    return new Map()
  }
}

async function writeCached(cacheClient, entries, logger) {
  if (!entries.length) return
  try {
    await cacheClient.putMany(entries)
  } catch (err) {
    logger?.warn?.(
      `[llm-job-filter] 缓存写入失败，不影响本次判定：${err instanceof Error ? err.message : err}`
    )
  }
}

/**
 * 列表阶段：缓存命中项直接复用，未命中项才送给模型；未命中结果成功后回写。
 *
 * @returns {Promise<{decisions: object[], cachedCount: number, requestedCount: number, sources: ('cache'|'fresh')[]}>}
 */
export async function classifyJobListWithCache({
  jobs,
  llmConfig,
  prompt,
  resumeMarkdown = '',
  request,
  retries,
  retryDelayMs,
  logger = console,
  cacheClient,
  cacheEnabled = false,
  /** 跳过缓存读取（但仍回写）：用于「不使用缓存结果，用新结果刷新缓存」 */
  skipCacheRead = false,
  batchSize = DEFAULT_LLM_LIST_BATCH_SIZE,
  onResponse
}) {
  const resumeHash = resumeHashOf(resumeMarkdown)
  if (!cacheEnabled || !cacheClient) {
    const decisions = []
    for (const batch of splitIntoBatches(jobs, batchSize)) {
      const batchDecisions = await classifyJobListWithLlm({
        llmConfig,
        prompt,
        jobs: batch,
        resumeMarkdown,
        request,
        retries,
        retryDelayMs,
        logger,
        onResponse: onResponse
          ? (response) => onResponse({ ...response, jobs: batch })
          : undefined
      })
      decisions.push(...batchDecisions)
    }
    // 进度展示要知道每个职位是缓存还是新请求；未开缓存时全部算新请求
    return {
      decisions,
      cachedCount: 0,
      requestedCount: jobs.length,
      sources: jobs.map(() => 'fresh')
    }
  }

  const entries = jobs.map((job) => buildListEntry({ llmConfig, prompt, resumeHash, job }))
  const cacheLookupStartedAt = Date.now()
  const cached = skipCacheRead ? new Map() : await readCached(cacheClient, entries, logger)
  const cacheLookupMs = Date.now() - cacheLookupStartedAt
  const decisions = new Array(jobs.length)
  const sources = new Array(jobs.length)
  const uncached = []
  jobs.forEach((job, index) => {
    const entry = entries[index]
    if (cached.has(entry.cacheKey)) {
      decisions[index] = cached.get(entry.cacheKey)
      sources[index] = 'cache'
    } else {
      uncached.push({ job, index, entry })
    }
  })

  if (uncached.length) {
    for (const batch of splitIntoBatches(uncached, batchSize)) {
      const batchJobs = batch.map((item) => item.job)
      const fresh = await classifyJobListWithLlm({
        llmConfig,
        prompt,
        jobs: batchJobs,
        resumeMarkdown,
        request,
        retries,
        retryDelayMs,
        logger,
        onResponse: onResponse
          ? (response) => onResponse({ ...response, jobs: batchJobs })
          : undefined
      })
      const writeEntries = []
      batch.forEach((item, freshIndex) => {
        const decision = fresh[freshIndex]
        decisions[item.index] = decision
        sources[item.index] = 'fresh'
        writeEntries.push(
          buildVerificationCacheEntry({
            stage: 'list',
            llmConfig,
            prompt,
            resumeHash,
            encryptJobId: item.entry.encryptJobId,
            jobSnapshot: buildListVerificationJobSnapshot(item.job),
            decision
          })
        )
      })
      await writeCached(cacheClient, writeEntries, logger)
    }
  }

  const cachedCount = jobs.length - uncached.length
  if (cachedCount > 0) {
    try {
      recordLlmRequestStat({ cacheHit: true })
      getDefaultAnalyticsClient().track('llm_request_finished', {
        purpose: 'filter_list',
        ok: true,
        duration_ms: Math.max(0, cacheLookupMs),
        cache_hit: true,
        stream: false
      })
    } catch {
      // 埋点失败不影响筛选
    }
  }
  return {
    decisions,
    cachedCount,
    requestedCount: uncached.length,
    sources
  }
}

/**
 * 详情阶段：缓存命中直接返回，未命中请求模型成功后回写。
 *
 * @returns {Promise<{decision: object, cached: boolean}>}
 */
export async function classifyJobDetailWithCache({
  job,
  encryptJobId,
  llmConfig,
  prompt,
  resumeMarkdown = '',
  request,
  retries,
  retryDelayMs,
  logger = console,
  cacheClient,
  cacheEnabled = false,
  /** 跳过缓存读取（但仍回写）：与列表阶段同义 */
  skipCacheRead = false
}) {
  const resumeHash = resumeHashOf(resumeMarkdown)
  if (!cacheEnabled || !cacheClient) {
    const decision = await classifyJobDetailWithLlm({
      llmConfig,
      prompt,
      job,
      resumeMarkdown,
      request,
      retries,
      retryDelayMs
    })
    return { decision, cached: false }
  }

  const entry = buildDetailEntry({ llmConfig, prompt, resumeHash, encryptJobId, job })
  const cacheLookupStartedAt = Date.now()
  const cached = skipCacheRead ? new Map() : await readCached(cacheClient, [entry], logger)
  if (cached.has(entry.cacheKey)) {
    try {
      recordLlmRequestStat({ cacheHit: true })
      getDefaultAnalyticsClient().track('llm_request_finished', {
        purpose: 'filter_detail',
        ok: true,
        duration_ms: Math.max(0, Date.now() - cacheLookupStartedAt),
        cache_hit: true,
        stream: false
      })
    } catch {
      // 埋点失败不影响筛选
    }
    return { decision: cached.get(entry.cacheKey), cached: true }
  }

  const decision = await classifyJobDetailWithLlm({
    llmConfig,
    prompt,
    job,
    resumeMarkdown,
    request,
    retries,
    retryDelayMs
  })
  await writeCached(
    cacheClient,
    [
      buildVerificationCacheEntry({
        stage: 'detail',
        llmConfig,
        prompt,
        resumeHash,
        encryptJobId: entry.encryptJobId,
        jobSnapshot: buildDetailVerificationJobSnapshot(job),
        decision
      })
    ],
    logger
  )
  return { decision, cached: false }
}
