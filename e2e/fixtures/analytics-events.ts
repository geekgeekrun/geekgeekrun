import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(currentDir, '..', '..')

export const ANALYTICS_OUTPUT_FILE_ENV = 'GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE'

/**
 * E2E 期间所有进程的埋点 JSONL 输出文件。
 * 默认写到 test-results/e2e-gtag-events.jsonl（test-results 已 gitignore，
 * Playwright 每轮启动会清理该目录）；可用 GGR_E2E_ANALYTICS_OUTPUT_FILE 覆盖。
 */
export const E2E_ANALYTICS_OUTPUT_FILE =
  process.env.GGR_E2E_ANALYTICS_OUTPUT_FILE?.trim() ||
  path.join(repoRoot, 'test-results', 'e2e-gtag-events.jsonl')

export function getE2eAnalyticsEnv(): Record<string, string> {
  return {
    [ANALYTICS_OUTPUT_FILE_ENV]: E2E_ANALYTICS_OUTPUT_FILE,
    // E2E 只写本地 JSONL，不向 GA 发送测试事件（即使构建里带凭证）
    GEEKGEEKRUN_ANALYTICS_LOCAL_ONLY: '1'
  }
}

export interface GtagEventRecord {
  id?: string
  name: string
  timestamp_micros: number
  params: Record<string, any>
}

export function readGtagEvents(filePath = E2E_ANALYTICS_OUTPUT_FILE): GtagEventRecord[] {
  let raw: string
  try {
    raw = fs.readFileSync(filePath, 'utf-8')
  } catch {
    return []
  }
  const out: GtagEventRecord[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as GtagEventRecord
      if (parsed && typeof parsed.name === 'string' && parsed.params) out.push(parsed)
    } catch {
      // 多进程并发追加时可能读到半行，忽略后下次轮询重试
    }
  }
  return out
}

export function getSessionIdForRuntime(runtimeDir: string): string | null {
  try {
    const raw = fs.readFileSync(path.join(runtimeDir, 'run', 'analytics-session.json'), 'utf-8')
    const parsed = JSON.parse(raw) as { session_id?: unknown }
    return typeof parsed.session_id === 'string' && parsed.session_id ? parsed.session_id : null
  } catch {
    return null
  }
}

export function readGtagEventsForRuntime(
  runtimeDir: string,
  filePath = E2E_ANALYTICS_OUTPUT_FILE
): GtagEventRecord[] {
  const sessionId = getSessionIdForRuntime(runtimeDir)
  if (!sessionId) return []
  return readGtagEvents(filePath).filter((event) => event.params?.session_id === sessionId)
}

export function waitForGtagEvent(
  runtimeDir: string,
  name: string,
  predicate: (event: GtagEventRecord) => boolean = () => true,
  { timeout = 10_000, filePath = E2E_ANALYTICS_OUTPUT_FILE } = {}
): Promise<GtagEventRecord> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeout
    const tick = () => {
      const found = readGtagEventsForRuntime(runtimeDir, filePath).find(
        (event) => event.name === name && predicate(event)
      )
      if (found) {
        resolve(found)
        return
      }
      if (Date.now() >= deadline) {
        reject(
          new Error(
            `等待埋点事件超时：${name}（session=${getSessionIdForRuntime(runtimeDir) ?? 'unknown'}）`
          )
        )
        return
      }
      setTimeout(tick, 150)
    }
    tick()
  })
}

export function expectGtagEvent(
  runtimeDir: string,
  name: string,
  predicate?: (event: GtagEventRecord) => boolean
): GtagEventRecord {
  const found = readGtagEventsForRuntime(runtimeDir).find(
    (event) => event.name === name && (!predicate || predicate(event))
  )
  if (!found) {
    const names = [...new Set(readGtagEventsForRuntime(runtimeDir).map((event) => event.name))]
    throw new Error(
      `未找到埋点事件：${name}（session=${getSessionIdForRuntime(runtimeDir) ?? 'unknown'}）；` +
        `已收到事件：${names.join(', ')}`
    )
  }
  return found
}

export async function waitForGtagEventName(
  runtimeDir: string,
  name: string,
  options: { timeout?: number; filePath?: string } = {}
): Promise<GtagEventRecord> {
  return waitForGtagEvent(runtimeDir, name, () => true, options)
}
