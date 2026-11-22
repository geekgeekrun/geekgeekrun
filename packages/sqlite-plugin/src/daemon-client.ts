/**
 * sqlite-plugin 调 daemon 的 HTTP 客户端。
 *
 * 从 runtime/run/daemon.lock 读端口和令牌，然后发 fetch。
 * worker 进程、UI 主进程、测试——都走同一条路径。
 *
 * ## 落库失败处置策略（2026-11-22 定，KI-11）
 *
 * 设计 D1 要求：3s 超时 → 重试一次 → 仍失败则**放弃本次操作并记录**，
 * 不把异常抛回任务主流程。这里按此实现：
 *  - 每次尝试独立超时（`AbortController` 3s），避免 fetch 挂住 hook 回调；
 *  - 失败（网络错误、超时、非 2xx）后等 100ms 重试一次；
 *  - 两次都失败后只 `console.warn` 一条带方法/路径/原因的日志，返回 null；
 *  - 不静默、不无限阻塞、不在 worker 侧引入新的持久化缓冲。
 *
 * 选择「丢弃并记录」而不是「本地缓冲补写」的理由见 design D1：守护进程不可达
 * 极罕见，缓冲会引入新的持久化点，而消灭多个持久化点正是本变更的目的。
 */
import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

export interface DaemonEndpointInfo {
  endpoint: string
  token: string
}

const REQUEST_TIMEOUT_MS = 3000
/** 首次 + 一次重试 */
const MAX_ATTEMPTS = 2
const RETRY_DELAY_MS = 100

let cachedEndpoint: DaemonEndpointInfo | null = null

export function readDaemonEndpoint(): DaemonEndpointInfo | null {
  // 每次现读——daemon 重启后端口和令牌会变
  const lockPath = path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
  try {
    const raw = fs.readFileSync(lockPath, 'utf-8')
    const lock = JSON.parse(raw) as { port?: unknown; token?: unknown }
    if (typeof lock.port !== 'number' || lock.port <= 0 || typeof lock.token !== 'string') {
      return null
    }
    cachedEndpoint = { endpoint: `http://127.0.0.1:${lock.port}`, token: lock.token }
    return cachedEndpoint
  } catch {
    return null
  }
}

function buildHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

function isDryRun(): boolean {
  return process.env.GEEKGEEKRUN_DRY_RUN === '1'
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** 单次 fetch，带独立超时；超时会以 AbortError 抛出，由调用方计入失败。 */
async function fetchOnce(
  ep: DaemonEndpointInfo,
  path: string,
  init: RequestInit
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(`${ep.endpoint}${path}`, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 按 D1 的策略发请求：超时 3s、重试一次、最终失败返回 null 并记录。
 *
 * 返回值是 `Response`；`null` 表示两次尝试都没拿到 2xx（或读不到锁文件），
 * 调用方按「本次操作被丢弃」处理，不得再抛异常。
 */
async function requestWithRetry(
  method: 'GET' | 'POST',
  path: string,
  makeInit: (token: string) => RequestInit
): Promise<Response | null> {
  let lastError: unknown = null

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const ep = readDaemonEndpoint()
    if (!ep) {
      lastError = new Error('daemon 未启动（daemon.lock 缺失）')
    } else {
      try {
        const res = await fetchOnce(ep, path, makeInit(ep.token))
        if (res.ok) return res
        const text = await res.text().catch(() => '')
        lastError = new Error(`HTTP ${res.status} ${text}`.trim())
      } catch (err) {
        lastError = err
      }
    }

    if (attempt < MAX_ATTEMPTS) {
      await sleep(RETRY_DELAY_MS)
    }
  }

  const action = method === 'GET' ? '查询' : '写入'
  console.warn(
    `[sqlite-plugin] daemon ${method} ${path} 失败，按既定策略丢弃本次${action}` +
      `（不阻塞主流程）：${errorMessage(lastError)}`
  )
  return null
}

export async function daemonGet<T>(path: string): Promise<T> {
  // 模拟运行：不读真实历史记录，也不把空历史当成真实去重依据
  if (isDryRun()) return null as T
  const res = await requestWithRetry('GET', path, (token) => ({
    method: 'GET',
    headers: buildHeaders(token)
  }))
  if (!res) return null as T
  // 可能是空响应体（daemon 返回 204）或 JSON null——都要优雅处理
  const text = await res.text()
  if (!text) return null as unknown as T
  try {
    return JSON.parse(text) as T
  } catch {
    return null as unknown as T
  }
}

export async function daemonPost<T>(path: string, body: unknown): Promise<T> {
  // 模拟运行：开聊/标记/AI 匹配等写入全部丢弃
  if (isDryRun()) return undefined as T
  const res = await requestWithRetry('POST', path, (token) => ({
    method: 'POST',
    headers: {
      ...buildHeaders(token),
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  }))
  if (!res) return null as T
  const text = await res.text().catch(() => '')
  if (!text) return null as T
  try {
    return JSON.parse(text) as T
  } catch {
    return null as T
  }
}
