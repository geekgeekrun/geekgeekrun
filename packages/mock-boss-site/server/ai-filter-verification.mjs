/**
 * 预览页里的 AI 职位筛选验证任务。
 *
 * 判定复用主流程的 `llm-job-filter.mjs` 两阶段口径；
 * 结果按内容哈希缓存在 daemon 数据库，失败只降级为未命中。
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  buildDetailVerificationJobSnapshot,
  buildListVerificationJobSnapshot,
  buildVerificationCacheEntry,
  computeVerificationPromptHash,
  createAiFilterVerificationCacheClient
} from '../../geek-auto-start-chat-with-boss/ai-filter-verification-cache.mjs'
import {
  DEFAULT_LLM_LIST_BATCH_SIZE,
  classifyJobDetailWithCache,
  classifyJobListWithCache
} from '../../geek-auto-start-chat-with-boss/llm-job-filter-cache.mjs'
import { pickUsableLlmConfig } from '../../geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import { readBossConfig } from './filter-preview.mjs'
import { resolveRuntimeHome } from './job-source.mjs'

const DEFAULT_BATCH_SIZE = DEFAULT_LLM_LIST_BATCH_SIZE
const DEFAULT_DETAIL_DELAY_MS = 100
const CACHE_REFRESH_INTERVAL_MS = 2000
const MAX_TASKS = 20

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function chunk(items, size) {
  const result = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}

function readLlmConfig() {
  const configPath =
    process.env.MOCK_LLM_CONFIG?.trim() ||
    path.join(resolveRuntimeHome(), 'config', 'llm.json')
  try {
    return pickUsableLlmConfig(JSON.parse(fs.readFileSync(configPath, 'utf8')))
  } catch {
    return null
  }
}

function toJobView(job) {
  const { listItem, detail } = job
  return {
    list: {
      encryptJobId: listItem.encryptJobId,
      brandName: listItem.brandName ?? '',
      jobName: listItem.jobName ?? '',
      jobExperience: listItem.jobExperience ?? '',
      degreeName: listItem.degreeName ?? '',
      salaryDesc: listItem.salaryDesc ?? '',
      cityName: listItem.cityName ?? ''
    },
    detail: {
      company: listItem.brandName ?? '',
      jobName: detail?.jobInfo?.jobName ?? '',
      positionName: detail?.jobInfo?.positionName ?? '',
      postDescription: detail?.jobInfo?.postDescription ?? '',
      activeTimeDesc: detail?.bossInfo?.activeTimeDesc ?? '',
      experience: listItem.jobExperience ?? '',
      degree: listItem.degreeName ?? '',
      salary: listItem.salaryDesc ?? '',
      city: listItem.cityName ?? ''
    }
  }
}

function buildEntries(jobs, context, stage) {
  return jobs.map((job) => {
    const view = toJobView(job)
    return buildVerificationCacheEntry({
      stage,
      llmConfig: context.llmConfig,
      prompt: context.prompt,
      encryptJobId: job.listItem.encryptJobId,
      jobSnapshot:
        stage === 'list'
          ? buildListVerificationJobSnapshot(view.list)
          : buildDetailVerificationJobSnapshot(view.detail)
    })
  })
}

function taskView(task) {
  return {
    taskId: task.taskId,
    promptHash: task.promptHash,
    model: task.model,
    scope: task.scope,
    status: task.status,
    error: task.error ?? null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    counts: task.counts,
    jobs: task.jobs
  }
}

/**
 * @param {object} [options]
 * @param {() => {jobs: object[]}} [options.getDataset]
 * @param {() => object} [options.readConfig]
 * @param {() => object | null} [options.readLlm]
 * @param {object} [options.cacheClient]
 * @param {typeof fetch} [options.request] 仅测试用：注入假模型请求
 */
export function createAiFilterVerificationService({
  getDataset,
  readConfig = readBossConfig,
  readLlm = readLlmConfig,
  cacheClient = createAiFilterVerificationCacheClient(),
  request,
  logger = console,
  batchSize = DEFAULT_BATCH_SIZE,
  detailDelayMs = DEFAULT_DETAIL_DELAY_MS
} = {}) {
  const tasks = new Map()
  const jobStateByJobId = new Map()
  let lastCacheRefreshAt = 0

  function currentContext() {
    const config = readConfig() ?? {}
    const matchType = config.jobFilterMatchType === 'ai' ? 'ai' : 'regex'
    const prompt =
      typeof config.jobFilterLlmPrompt === 'string'
        ? config.jobFilterLlmPrompt.trim()
        : ''
    return {
      config,
      matchType,
      prompt,
      promptHash: computeVerificationPromptHash(prompt),
      llmConfig: readLlm()
    }
  }

  function rememberState(promptHash, jobId, state) {
    jobStateByJobId.set(jobId, { promptHash, ...state })
  }

  function currentJobStates(promptHash) {
    const result = {}
    for (const [jobId, state] of jobStateByJobId) {
      if (state.promptHash === promptHash) result[jobId] = state
    }
    return result
  }

  async function refreshVisibleStates(context, jobs) {
    if (!cacheClient || !context.prompt || !context.llmConfig) return
    if (Date.now() - lastCacheRefreshAt < CACHE_REFRESH_INTERVAL_MS) return
    lastCacheRefreshAt = Date.now()
    try {
      const listEntries = buildEntries(jobs, context, 'list')
      const cachedList = await cacheClient.getMany(listEntries)
      const detailCandidates = []
      const keyToJobId = new Map()
      listEntries.forEach((entry, index) => {
        keyToJobId.set(entry.cacheKey, jobs[index].listItem.encryptJobId)
      })
      for (const [cacheKey, decision] of cachedList) {
        const jobId = keyToJobId.get(cacheKey)
        if (!jobId) continue
        if (decision.status === 'match') {
          detailCandidates.push(jobs.find((job) => job.listItem.encryptJobId === jobId))
          rememberState(context.promptHash, jobId, {
            stage: 'list',
            status: 'needs-detail',
            decision,
            cached: true
          })
        } else {
          rememberState(context.promptHash, jobId, {
            stage: 'list',
            status: 'done',
            decision,
            cached: true
          })
        }
      }
      if (detailCandidates.length) {
        const detailEntries = buildEntries(detailCandidates, context, 'detail')
        const cachedDetail = await cacheClient.getMany(detailEntries)
        const detailKeyToJobId = new Map()
        detailEntries.forEach((entry, index) => {
          detailKeyToJobId.set(entry.cacheKey, detailCandidates[index].listItem.encryptJobId)
        })
        for (const [cacheKey, decision] of cachedDetail) {
          const jobId = detailKeyToJobId.get(cacheKey)
          if (!jobId) continue
          rememberState(context.promptHash, jobId, {
            stage: 'detail',
            status: 'done',
            decision,
            cached: true
          })
        }
      }
    } catch (err) {
      logger?.warn?.(
        `[mock-ai-verify] 读取缓存失败，按无结果处理：${err instanceof Error ? err.message : err}`
      )
    }
  }

  async function preflight(context, jobs, useCache = true) {
    let cachedCount = 0
    let listRequestCount = jobs.length
    let detailCalls = 0
    if (useCache && cacheClient) {
      try {
        const entries = buildEntries(jobs, context, 'list')
        const cached = await cacheClient.getMany(entries)
        listRequestCount = jobs.length - cached.size
        const keyToJob = new Map(entries.map((entry, index) => [entry.cacheKey, jobs[index]]))
        const detailCandidates = []
        for (const [cacheKey, decision] of cached) {
          if (decision.status === 'match') {
            const job = keyToJob.get(cacheKey)
            if (job) detailCandidates.push(job)
          } else {
            cachedCount += 1
          }
        }
        // 列表命中 match 只表示「进入详情复核」：详情也命中才算完全命中，
        // 否则才是一次真实的新增详情调用（KI-43）。
        if (detailCandidates.length) {
          const detailEntries = buildEntries(detailCandidates, context, 'detail')
          const cachedDetail = await cacheClient.getMany(detailEntries)
          cachedCount += cachedDetail.size
          detailCalls += detailCandidates.length - cachedDetail.size
        }
      } catch {
        // 预检失败只影响提示里的数字，不阻止验证
      }
    }
    return {
      cachedCount,
      requestPlan: {
        listBatches: Math.ceil(listRequestCount / batchSize),
        detailCalls
      }
    }
  }

  async function runTask(task, context, jobs) {
    try {
      for (const batch of chunk(jobs, batchSize)) {
        if (task.status !== 'running') return
        const nowContext = currentContext()
        if (
          nowContext.promptHash !== task.promptHash ||
          (nowContext.llmConfig?.model ?? '') !== task.model
        ) {
          task.status = 'cancelled'
          return
        }
        const listJobs = batch.map((job) => toJobView(job).list)
        const result = await classifyJobListWithCache({
          jobs: listJobs,
          llmConfig: context.llmConfig,
          prompt: context.prompt,
          request,
          cacheClient,
          // 不勾选「使用缓存结果」时跳过读取，但新结果仍回写缓存
          cacheEnabled: true,
          skipCacheRead: task.useCache === false,
          batchSize,
          logger
        })
        task.counts.cached += result.cachedCount
        task.counts.requested += result.requestedCount
        result.decisions.forEach((decision, index) => {
          const jobId = batch[index].listItem.encryptJobId
          task.jobs[jobId] = {
            stage: 'list',
            status: 'done',
            decision,
            cached: false
          }
          if (decision.status !== 'match' || task.scope === 'list') {
            task.counts.done += 1
          }
          rememberState(task.promptHash, jobId, task.jobs[jobId])
        })
        task.updatedAt = new Date().toISOString()
      }

      if (task.scope !== 'list') {
        const detailJobs = jobs.filter(
          (job) => task.jobs[job.listItem.encryptJobId]?.decision?.status === 'match'
        )
        for (const job of detailJobs) {
          if (task.status !== 'running') return
          const nowContext = currentContext()
          if (
            nowContext.promptHash !== task.promptHash ||
            (nowContext.llmConfig?.model ?? '') !== task.model
          ) {
            task.status = 'cancelled'
            return
          }
          const jobId = job.listItem.encryptJobId
          const { decision, cached } = await classifyJobDetailWithCache({
            job: toJobView(job).detail,
            encryptJobId: jobId,
            llmConfig: context.llmConfig,
            prompt: context.prompt,
            request,
            cacheClient,
            // 不勾选「使用缓存结果」时跳过读取，但新结果仍回写缓存
          cacheEnabled: true,
          skipCacheRead: task.useCache === false,
            logger
          })
          task.jobs[jobId] = {
            stage: 'detail',
            status: 'done',
            decision,
            cached
          }
          rememberState(task.promptHash, jobId, task.jobs[jobId])
          if (cached) task.counts.cached += 1
          else task.counts.requested += 1
          task.counts.done += 1
          task.updatedAt = new Date().toISOString()
          if (detailDelayMs > 0) await sleep(detailDelayMs)
        }
      }

      if (task.status === 'running') task.status = 'completed'
    } catch (err) {
      task.status = 'failed'
      task.error = err instanceof Error ? err.message : String(err)
      logger?.warn?.(`[mock-ai-verify] 验证任务失败：${task.error}`)
    } finally {
      task.updatedAt = new Date().toISOString()
    }
  }

  function resolveJobs(context, jobIds) {
    if (context.matchType !== 'ai' || !context.prompt) {
      return { error: 'AI_FILTER_NOT_ENABLED' }
    }
    if (!context.llmConfig) return { error: 'LLM_UNAVAILABLE' }
    if (!getDataset) return { error: 'DATASET_UNAVAILABLE' }
    const dataset = getDataset()
    const wantedIds = Array.isArray(jobIds) ? new Set(jobIds) : new Set()
    const jobs = (dataset?.jobs ?? []).filter((job) =>
      wantedIds.has(job.listItem.encryptJobId)
    )
    if (!jobs.length) return { error: 'NO_VALID_JOBS' }
    return { jobs }
  }

  return {
    async preflight({ jobIds, useCache = true } = {}) {
      const context = currentContext()
      const resolved = resolveJobs(context, jobIds)
      if (resolved.error) return { error: resolved.error }
      const plan = await preflight(context, resolved.jobs, useCache !== false)
      return {
        promptHash: context.promptHash,
        total: resolved.jobs.length,
        ...plan
      }
    },

    async createTask({ jobIds, scope = 'full', useCache = true } = {}) {
      const context = currentContext()
      const resolved = resolveJobs(context, jobIds)
      if (resolved.error) return { error: resolved.error }
      const jobs = resolved.jobs

      const useCacheEnabled = useCache !== false
      const signature = `${context.promptHash}|${jobs
        .map((job) => job.listItem.encryptJobId)
        .sort()
        .join(',')}|${scope}|${useCacheEnabled ? 'cache' : 'nocache'}`
      for (const task of tasks.values()) {
        if (task.status === 'running' && task.signature === signature) {
          return {
            taskId: task.taskId,
            promptHash: task.promptHash,
            status: task.status,
            merged: true,
            ...task.counts
          }
        }
      }

      const plan = await preflight(context, jobs, useCacheEnabled)
      const taskId = `ai-verify-${randomUUID()}`
      const now = new Date().toISOString()
      const task = {
        taskId,
        signature,
        promptHash: context.promptHash,
        model: context.llmConfig.model,
        scope,
        useCache: useCacheEnabled,
        jobIds: jobs.map((job) => job.listItem.encryptJobId),
        status: 'running',
        error: null,
        createdAt: now,
        updatedAt: now,
        counts: {
          total: jobs.length,
          done: 0,
          cached: 0,
          requested: 0
        },
        jobs: {}
      }
      tasks.set(taskId, task)
      while (tasks.size > MAX_TASKS) {
        const oldest = tasks.keys().next().value
        tasks.delete(oldest)
      }
      void runTask(task, context, jobs)
      return {
        taskId,
        promptHash: task.promptHash,
        status: task.status,
        cachedCount: plan.cachedCount,
        requestPlan: plan.requestPlan
      }
    },

    getTask(taskId) {
      const task = tasks.get(taskId)
      return task ? taskView(task) : null
    },

    cancelTask(taskId) {
      const task = tasks.get(taskId)
      if (!task || task.status !== 'running') return { ok: false }
      task.status = 'cancelled'
      task.updatedAt = new Date().toISOString()
      return { ok: true }
    },

    /**
     * 模拟运行优先级更高：启动时取消仍在跑的手动评估，避免两个写入方同时改缓存与预览状态。
     */
    cancelRunningTasks() {
      let cancelled = 0
      for (const task of tasks.values()) {
        if (task.status !== 'running') continue
        task.status = 'cancelled'
        task.updatedAt = new Date().toISOString()
        cancelled += 1
      }
      return { cancelled }
    },

    async getPreviewState() {
      const context = currentContext()
      if (getDataset) {
        const dataset = getDataset()
        await refreshVisibleStates(context, dataset?.jobs ?? [])
      }
      let latestTask = null
      for (const task of tasks.values()) {
        if (task.promptHash === context.promptHash) latestTask = task
      }
      return {
        promptHash: context.promptHash,
        mode: context.matchType,
        jobs: currentJobStates(context.promptHash),
        task: latestTask
          ? {
              taskId: latestTask.taskId,
              status: latestTask.status,
              counts: latestTask.counts,
              error: latestTask.error,
              useCache: latestTask.useCache !== false,
              // 仍在判定中的职位：卡片据此显示「AI正在评估」（无论是否已有缓存结果）
              pendingJobIds:
                latestTask.status === 'running'
                  ? (latestTask.jobIds ?? []).filter((jobId) => {
                      const state = latestTask.jobs[jobId]
                      if (!state) return true
                      // 列表阶段通过、还要进详情复核的职位仍算在评估中
                      return (
                        latestTask.scope !== 'list' &&
                        state.stage === 'list' &&
                        state.decision?.status === 'match'
                      )
                    })
                  : []
            }
          : null
      }
    }
  }
}
