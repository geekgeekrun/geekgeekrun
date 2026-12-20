import { WebSocket } from 'ws'

/**
 * MCP 的守护进程会话。
 *
 * 为什么必须真的连 WS：
 *   `KI-12` 的根因是 MCP 只走 HTTP——它自己编了一个 `session:mcp-<pid>` 当 owner，
 *   守护进程的会话登记表里根本没有这条连接。于是 MCP 被 SIGKILL / 崩溃时，
 *   客户端自清理来不及执行，而守护进程也**不知道**该回收谁，任务成了孤儿。
 *
 * 连上 `/events` 并收到 `session-established` 之后，owner 用服务端下发的
 * `session:<id>`，断开由守护进程统一回收：SIGTERM 能回收，SIGKILL 也能。
 *
 * 同一个连接还负责缓存 `worker-exited`：守护进程只广播一次并随即从内存删除，
 * 不在 MCP 侧留一份，Agent 就永远读不到任务结束后的退出原因（KI-48）。
 */
export interface McpDaemonSession {
  sessionId: string
  owner: string
  close: () => void
  /** 最近一次已知的退出原因；没有或已过期返回 null */
  getLastExit: (workerId: string) => McpExitRecord | null
  /** 新任务启动时清掉同键旧记录，避免旧退出原因覆盖新任务 */
  clearLastExit: (workerId: string) => void
}

export interface McpExitRecord {
  workerId: string
  taskId?: string
  code: string
  message?: string
  detail?: Record<string, unknown>
  at: number
  restarting?: boolean
}

export interface ExitCache {
  record: (entry: McpExitRecord) => void
  get: (workerId: string) => McpExitRecord | null
  clear: (workerId: string) => void
  readonly size: number
}

export interface CreateExitCacheOptions {
  ttlMs?: number
  maxEntries?: number
  now?: () => number
}

const DEFAULT_EXIT_TTL_MS = 10 * 60 * 1000
const DEFAULT_EXIT_CACHE_MAX = 100

/**
 * 有界、带 TTL 的退出原因缓存。
 *
 * 单独抽出来是为了能直接用假时钟测 TTL 与上限，不必真的等 10 分钟或发 101 个 WebSocket 帧。
 */
export function createExitCache(options: CreateExitCacheOptions = {}): ExitCache {
  const ttlMs = options.ttlMs ?? DEFAULT_EXIT_TTL_MS
  const maxEntries = options.maxEntries ?? DEFAULT_EXIT_CACHE_MAX
  const now = options.now ?? Date.now
  const entries = new Map<string, McpExitRecord>()

  function prune(): void {
    const cutoff = now() - ttlMs
    for (const [workerId, entry] of entries) {
      if (entry.at < cutoff) entries.delete(workerId)
    }
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value
      if (oldest === undefined) break
      entries.delete(oldest)
    }
  }

  return {
    record(entry) {
      // delete + set 让最近一次覆盖同时把键移到 Map 尾部（LRU 顺序）
      entries.delete(entry.workerId)
      entries.set(entry.workerId, entry)
      prune()
    },
    get(workerId) {
      prune()
      return entries.get(workerId) ?? null
    },
    clear(workerId) {
      entries.delete(workerId)
    },
    get size() {
      prune()
      return entries.size
    }
  }
}

export interface ConnectDaemonSessionOptions {
  /** 形如 http://127.0.0.1:54321 */
  endpoint: string
  token: string
  timeoutMs?: number
}

function toWsUrl(endpoint: string): string {
  if (endpoint.startsWith('https://')) {
    return `wss://${endpoint.slice('https://'.length)}/events`
  }
  if (endpoint.startsWith('http://')) {
    return `ws://${endpoint.slice('http://'.length)}/events`
  }
  // 已经是 ws(s):// 的调用方（测试）也接受
  return endpoint.endsWith('/events') ? endpoint : `${endpoint}/events`
}

function parseExitRecord(message: Record<string, unknown>): McpExitRecord | null {
  const workerId = message.workerId
  if (typeof workerId !== 'string' || workerId === '') return null

  const reason =
    message.reason && typeof message.reason === 'object'
      ? (message.reason as Record<string, unknown>)
      : null
  const code =
    typeof reason?.code === 'string'
      ? reason.code
      : typeof message.code === 'number'
        ? `EXIT_CODE_${message.code}`
        : 'UNKNOWN'

  return {
    workerId,
    taskId: typeof message.taskId === 'string' ? message.taskId : undefined,
    code,
    message: typeof reason?.message === 'string' ? reason.message : undefined,
    detail:
      reason?.detail && typeof reason.detail === 'object' && !Array.isArray(reason.detail)
        ? (reason.detail as Record<string, unknown>)
        : undefined,
    at: Date.now(),
    restarting: message.restarting === true
  }
}

/**
 * 建立会话；收到 session-established 才 resolve。
 *
 * 不接受「open 就算连上」：sessionId 是 open 之后的一帧，提前 resolve 会让
 * 紧接着的 start_task 落到 detached——那正是要修的归属缺口。
 */
export function connectDaemonSession(
  opts: ConnectDaemonSessionOptions
): Promise<McpDaemonSession> {
  const { endpoint, token, timeoutMs = 5_000 } = opts
  const url = toWsUrl(endpoint)
  const exitCache = createExitCache()

  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` }
    })

    let settled = false
    const timer = setTimeout(() => {
      finish(new Error(`连接守护进程事件通道超时（${timeoutMs}ms）`))
    }, timeoutMs)

    function finish(err?: Error, session?: McpDaemonSession): void {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (err || !session) {
        try {
          ws.terminate()
        } catch {
          // 已断开即可
        }
        reject(err ?? new Error('未收到 session-established'))
        return
      }
      // 连上之后仍要吞掉后续错误，否则 EventEmitter 的 'error' 会掀翻进程
      ws.on('error', () => {})
      resolve(session)
    }

    ws.on('message', (data) => {
      let message: Record<string, unknown>
      try {
        message = JSON.parse(String(data)) as Record<string, unknown>
      } catch {
        return
      }

      // 退出事件可能在握手前后到达；先缓存，不依赖握手是否已完成
      if (message.type === 'worker-exited') {
        const entry = parseExitRecord(message)
        if (entry) exitCache.record(entry)
        return
      }

      if (message.type !== 'session-established' || typeof message.sessionId !== 'string') {
        return
      }
      const sessionId = message.sessionId
      finish(undefined, {
        sessionId,
        owner: `session:${sessionId}`,
        close: () => {
          try {
            ws.close()
          } catch {
            // 已关闭
          }
        },
        getLastExit: (workerId) => exitCache.get(workerId),
        clearLastExit: (workerId) => exitCache.clear(workerId)
      })
    })

    ws.on('error', (err) => {
      finish(err instanceof Error ? err : new Error(String(err)))
    })
    ws.on('close', () => {
      finish(new Error('事件通道在 session-established 之前关闭'))
    })
  })
}
