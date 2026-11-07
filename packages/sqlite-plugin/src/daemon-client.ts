/**
 * sqlite-plugin 调 daemon 的 HTTP 客户端。
 *
 * 从 runtime/run/daemon.lock 读端口和令牌，然后发 fetch。
 * worker 进程、UI 主进程、测试——都走同一条路径。
 */
import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

export interface DaemonEndpointInfo {
  endpoint: string
  token: string
}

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

export async function daemonGet<T>(path: string): Promise<T> {
  // 模拟运行：不读真实历史记录，也不把空历史当成真实去重依据
  if (isDryRun()) return null as T
  const ep = readDaemonEndpoint()
  if (!ep) throw new Error('[sqlite-plugin] daemon 未启动（daemon.lock 缺失）')
  const res = await fetch(`${ep.endpoint}${path}`, {
    method: 'GET',
    headers: buildHeaders(ep.token)
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`[sqlite-plugin] daemon GET ${path} failed: HTTP ${res.status} ${text}`)
  }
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
  const ep = readDaemonEndpoint()
  if (!ep) throw new Error('[sqlite-plugin] daemon 未启动（daemon.lock 缺失）')
  const res = await fetch(`${ep.endpoint}${path}`, {
    method: 'POST',
    headers: { ...buildHeaders(ep.token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`[sqlite-plugin] daemon POST ${path} failed: HTTP ${res.status} ${text}`)
  }
  return res.json() as Promise<T>
}