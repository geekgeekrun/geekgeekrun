import { WebSocket } from 'ws'

/**
 * MCP 的守护进程会话。
 *
 * 为什么必须真的连 WS：
 *   `KI-12` 的根因是 MCP 只走 HTTP——它自己编了一个 `session:mcp-<pid>` 当 owner，
 *   守护进程的会话登记表里根本没有这条连接。于是 MCP 被 SIGKILL / 崩溃时，
 *   客户端自清理来不及执行，而守护进程也**不知道**该回收谁，任务就成了孤儿。
 *
 * 连上 `/events` 并收到 `session-established` 之后，owner 用服务端下发的
 * `session:<id>`，断开由守护进程统一回收：SIGTERM 能回收，SIGKILL 也能。
 */
export interface McpDaemonSession {
  sessionId: string
  owner: string
  close: () => void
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

  return new Promise<McpDaemonSession>((resolve, reject) => {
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
      let message: { type?: unknown; sessionId?: unknown }
      try {
        message = JSON.parse(String(data))
      } catch {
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
        }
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
