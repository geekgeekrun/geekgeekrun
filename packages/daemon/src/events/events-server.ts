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
  /**
   * 会话消失时的回调（正常断开与心跳判死**两条路径**都会触发，且每个会话只触发一次）。
   *
   * 归属回收由调用方注入，而不是在这里直接依赖 TaskManagerService——事件通道
   * 不该知道「任务」这件事，它只负责如实报告「这个会话没了」。
   */
  onSessionGone?: (sessionId: string) => void
  /** 覆盖心跳间隔，仅测试用 */
  heartbeatIntervalMs?: number
}): { close: () => Promise<void>; broadcast: (message: unknown) => void } {
  const { httpServer, sessions, ctx, onSessionGone, heartbeatIntervalMs = HEARTBEAT_INTERVAL_MS } = params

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
  // 上一轮心跳是否收到过回应。没有回应的连接会在下一轮被判定为死连接。
  const respondedSinceLastPing = new WeakSet<WebSocket>()

  /**
   * 会话注销的唯一入口。
   *
   * 三条路径（close / error / 心跳判死）都必须经过它：此前它们各自只做
   * `sessions.remove`，谁也没有回收该会话名下的任务；而心跳判死那条连
   * `onSessionGone` 都没有对应物。用一个幂等的 forget 收口，避免再次漏掉某一条。
   */
  const goneSessions = new Set<string>()
  const forget = (sessionId: string | undefined): void => {
    if (!sessionId || goneSessions.has(sessionId)) {
      return
    }
    goneSessions.add(sessionId)
    sessions.remove(sessionId)
    try {
      onSessionGone?.(sessionId)
    } catch (err) {
      // 回收失败不能影响其它会话的清理
      console.error('[events] onSessionGone 处理失败:', err)
    }
  }

  wss.on('connection', (socket) => {
    const sessionId = randomUUID()
    socketToSessionId.set(socket, sessionId)
    respondedSinceLastPing.add(socket)
    sessions.add(sessionId)

    // 把会话身份告诉客户端。
    //
    // 这是「归属」能落地的前提：客户端启动任务时要声明 owner=session:<id>，
    // 而 sessionId 由服务端生成。此前服务端自己留着不发，客户端无从声明归属，
    // 于是所有任务都落到 detached——归属模型形同虚设。
    try {
      socket.send(JSON.stringify({ type: 'session-established', sessionId }))
    } catch (err) {
      console.error('[events] 下发 sessionId 失败:', err)
    }

    socket.on('pong', () => {
      respondedSinceLastPing.add(socket)
    })
    socket.on('close', () => {
      forget(socketToSessionId.get(socket))
    })
    socket.on('error', () => {
      forget(socketToSessionId.get(socket))
    })
  })

  /**
   * 心跳不只是保活，更是**空转判定的前提**。
   *
   * 「有没有会话」将决定守护进程要不要自行退出。若一条连接已经死了而服务端不
   * 知道（对端进程被强杀、网络栈没来得及发 FIN），它就会一直被算作一个活着的
   * 会话，守护进程于是永远不退——本变更想消灭的正是这个。
   *
   * 因此这里不是「发个 ping 就完事」，而是要**收回应**：一轮没回应即判死并断开。
   */
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (socket.readyState !== socket.OPEN) {
        continue
      }
      if (!respondedSinceLastPing.has(socket)) {
        // 上一轮 ping 没等到 pong：判为死连接。
        // 走 forget 而不是只 sessions.remove——对端被强杀时没有 close 事件，
        // 这条路径同样要回收它名下的任务，否则任务就此成为孤儿。
        forget(socketToSessionId.get(socket))
        socket.terminate()
        continue
      }
      respondedSinceLastPing.delete(socket)
      socket.ping()
    }
  }, heartbeatIntervalMs)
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
