import { randomUUID } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { WebSocketServer, type WebSocket } from 'ws'
import { authorizeRequest } from '../auth/authorize.js'
import type { SessionRegistry } from '../sessions/session-registry.js'
import type { DaemonContext } from '../runtime/daemon-context.js'

export const EVENTS_PATH = '/events'

/** 心跳间隔。本阶段 WS 只做单向广播，心跳是唯一的流量。 */
const HEARTBEAT_INTERVAL_MS = 30_000

/**
 * 事件通道：**单向广播**。
 *
 * 这里直接用 `ws` 挂在 Nest 的底层 HTTP server 上，而不是走 Nest 的 WS 网关——
 * 因为 spec 要求「握手鉴权失败不建立会话」，需要在 upgrade 阶段就拒绝，
 * `verifyClient` 是最直接的位置；经网关只能在连接建立后再断开，语义不同。
 *
 * 准入判定与 HTTP 侧**共用** `authorizeRequest`：两扇门不允许各写一遍。
 */
export function attachEventsServer(params: {
  httpServer: HttpServer
  sessions: SessionRegistry
  ctx: DaemonContext
}): { close: () => Promise<void>; broadcast: (message: unknown) => void } {
  const { httpServer, sessions, ctx } = params

  const wss = new WebSocketServer({
    server: httpServer,
    path: EVENTS_PATH,
    verifyClient: (info, done) => {
      const result = authorizeRequest(info.req.headers, ctx.token)
      if (result.ok) {
        done(true)
        return
      }
      done(false, result.status, result.reason)
    }
  })

  const socketToSessionId = new WeakMap<WebSocket, string>()

  wss.on('connection', (socket) => {
    const sessionId = randomUUID()
    socketToSessionId.set(socket, sessionId)
    sessions.add(sessionId)

    socket.on('close', () => {
      sessions.remove(sessionId)
    })
    socket.on('error', () => {
      sessions.remove(sessionId)
    })
  })

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.readyState === socket.OPEN) {
        socket.ping()
      }
    }
  }, HEARTBEAT_INTERVAL_MS)
  heartbeat.unref?.()

  const broadcast = (message: unknown): void => {
    const payload = JSON.stringify(message)
    for (const socket of wss.clients) {
      if (socket.readyState === socket.OPEN) {
        socket.send(payload)
      }
    }
  }

  const close = async (): Promise<void> => {
    clearInterval(heartbeat)
    for (const socket of wss.clients) {
      socket.terminate()
    }
    await new Promise<void>((resolve) => {
      wss.close(() => resolve())
    })
  }

  return { close, broadcast }
}
