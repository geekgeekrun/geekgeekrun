/**
 * AI 职位筛选验证结果的缓存 key、序列化与 daemon 客户端。
 *
 * 缓存按内容寻址：阶段 + 筛选提示词版本 + 模型 + Prompt + 职位可见字段任一变化
 * 都会得到新 key，旧结果因此自然失效。只改 system 里的判定口径、不改用户 Prompt
 * 时，用户 Prompt 哈希不变，所以还要把 `LLM_FILTER_PROMPT_VERSION` 带进 key，
 * 否则旧口径的判定会一直被命中。
 * 不走 `sqlite-plugin/daemon-client` 的 `GEEKGEEKRUN_DRY_RUN` 丢弃逻辑——
 * 模拟运行需要读写它，而业务记录仍然保持 dry-run 不写。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'
import { LLM_FILTER_PROMPT_VERSION } from './llm-job-filter.mjs'

export const AI_FILTER_VERIFICATION_CACHE_ENV = 'GEEKGEEKRUN_AI_FILTER_CACHE'
export const AI_FILTER_VERIFICATION_CACHE_API_PREFIX = '/api/filter-verification/cache'

const DETAIL_DESCRIPTION_LIMIT = 4000
const DECISION_FIELDS = [
  'status',
  'reasonType',
  'matchScore',
  'explain',
  'reason',
  'shouldMarkNotSuit'
]

export function isAiFilterVerificationCacheEnabled(env = process.env) {
  return env?.[AI_FILTER_VERIFICATION_CACHE_ENV] === 'readwrite'
}

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

/** 键序稳定，避免同一对象的字段顺序不同导致不同 key */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function providerOriginOf(url) {
  const raw = normalizeText(url)
  if (!raw) return ''
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}

export function computeVerificationPromptHash(prompt) {
  return sha256Hex(normalizeText(prompt))
}

export function buildListVerificationJobSnapshot(job = {}) {
  return {
    id: job.encryptJobId ?? job.encryptId ?? '',
    company: job.brandName ?? job.companyName ?? '',
    jobName: job.jobName ?? job.positionName ?? '',
    experience: job.jobExperience ?? job.experienceName ?? '',
    degree: job.degreeName ?? job.degree ?? '',
    salary: job.salaryDesc ?? job.salary ?? '',
    city: job.cityName ?? job.city ?? ''
  }
}

export function buildDetailVerificationJobSnapshot(job = {}) {
  const description =
    typeof job.postDescription === 'string' ? job.postDescription : ''
  return {
    company: job.company ?? '',
    jobName: job.jobName ?? '',
    positionName: job.positionName ?? '',
    postDescription: description.slice(0, DETAIL_DESCRIPTION_LIMIT),
    activeTimeDesc: job.activeTimeDesc ?? '',
    experience: job.experience ?? '',
    degree: job.degree ?? '',
    salary: job.salary ?? '',
    city: job.city ?? ''
  }
}

export function sanitizeVerificationDecision(decision = {}) {
  const result = {}
  for (const field of DECISION_FIELDS) {
    if (field in decision) result[field] = decision[field]
  }
  return result
}

/**
 * @param {object} input
 * @param {'list'|'detail'} input.stage
 * @param {object} [input.llmConfig]
 * @param {string} [input.prompt]
 * @param {object} input.jobSnapshot
 */
export function buildVerificationCacheEntry({
  stage,
  llmConfig,
  prompt,
  encryptJobId,
  jobSnapshot,
  resumeHash = '',
  decision
}) {
  const model = normalizeText(llmConfig?.model)
  const origin = providerOriginOf(llmConfig?.providerCompleteApiUrl)
  const promptHash = computeVerificationPromptHash(prompt)
  const jobHash = sha256Hex(stableStringify(jobSnapshot))
  const resumeIdentity = normalizeText(resumeHash)
  const cacheKey = sha256Hex(
    [
      stage,
      `filter-prompt-v${LLM_FILTER_PROMPT_VERSION}`,
      origin,
      model,
      normalizeText(prompt),
      resumeIdentity,
      stableStringify(jobSnapshot)
    ].join('\n')
  )
  return {
    cacheKey,
    stage,
    promptHash,
    model,
    encryptJobId: encryptJobId ?? '',
    jobHash,
    decision: sanitizeVerificationDecision(decision)
  }
}

export function readDaemonEndpointFromRuntime(runtimeHome = getRuntimeFolderPath()) {
  const lockPath = path.join(runtimeHome, 'run', 'daemon.lock')
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
    if (typeof lock.port !== 'number' || lock.port <= 0) return null
    if (typeof lock.token !== 'string' || !lock.token) return null
    return { endpoint: `http://127.0.0.1:${lock.port}`, token: lock.token }
  } catch {
    return null
  }
}

function parseDecisionJson(value) {
  if (typeof value !== 'string' || !value) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object'
      ? sanitizeVerificationDecision(parsed)
      : null
  } catch {
    return null
  }
}

function toWireEntry(entry) {
  return {
    cacheKey: entry.cacheKey,
    stage: entry.stage,
    promptHash: entry.promptHash,
    model: entry.model,
    encryptJobId: entry.encryptJobId ?? '',
    jobHash: entry.jobHash ?? '',
    decisionJson: JSON.stringify(sanitizeVerificationDecision(entry.decision))
  }
}

/**
 * @param {object} [options]
 * @param {() => ({endpoint: string, token: string} | null)} [options.readEndpoint]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createAiFilterVerificationCacheClient({
  readEndpoint = () => readDaemonEndpointFromRuntime(),
  fetchImpl = globalThis.fetch,
  logger = console
} = {}) {
  async function post(pathname, body) {
    const endpoint = readEndpoint()
    if (!endpoint) return null
    try {
      const response = await fetchImpl(`${endpoint.endpoint}${pathname}`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${endpoint.token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify(body)
      })
      if (!response?.ok) {
        logger?.warn?.(
          `[ai-filter-cache] daemon 返回 ${response?.status ?? 'unknown'}：${pathname}`
        )
        return null
      }
      return await response.json()
    } catch (err) {
      logger?.warn?.(
        `[ai-filter-cache] 请求失败，按未命中处理：${err instanceof Error ? err.message : err}`
      )
      return null
    }
  }

  return {
    /**
     * @param {Array<string | {cacheKey: string}>} entries
     * @returns {Promise<Map<string, object>>}
     */
    async getMany(entries) {
      const keys = (entries ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.cacheKey))
        .filter((key) => typeof key === 'string' && key)
      if (!keys.length) return new Map()
      const data = await post(`${AI_FILTER_VERIFICATION_CACHE_API_PREFIX}/batch-get`, {
        keys
      })
      const result = new Map()
      for (const entry of Array.isArray(data?.entries) ? data.entries : []) {
        const decision = parseDecisionJson(entry?.decisionJson)
        if (decision) result.set(entry.cacheKey, decision)
      }
      return result
    },

    async putMany(entries) {
      const wireEntries = (entries ?? [])
        .filter((entry) => entry?.cacheKey && entry?.stage)
        .map(toWireEntry)
      if (!wireEntries.length) return
      await post(`${AI_FILTER_VERIFICATION_CACHE_API_PREFIX}/upsert`, {
        entries: wireEntries
      })
    },

    async touch(keys) {
      const validKeys = (keys ?? []).filter((key) => typeof key === 'string' && key)
      if (!validKeys.length) return
      await post(`${AI_FILTER_VERIFICATION_CACHE_API_PREFIX}/touch`, {
        keys: validKeys
      })
    }
  }
}
