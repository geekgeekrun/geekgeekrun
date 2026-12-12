/**
 * 守护进程客户端 — P8 重写版。
 *
 * 旧实现走 Unix socket / named pipe + JSONL（split2 按行分割 + _callbackUuid 配对）。
 * 新版走 daemon 的 HTTP REST + WebSocket 事件通道：
 *
 *   请求-响应（ping / start-worker / stop-worker / get-status /
 *   check-should-exit / worker-screenshot / worker-to-gui-message）→ HTTP fetch
 *
 *   守护进程推送（worker-exited / status / worker-to-gui-message 广播）
 *   → WebSocket `/events`
 *
 * 对外 API（connectToDaemon / sendToDaemon / daemonEE / closeDaemonClient）
 * 保持不变；另导出 getSessionId() 供归属声明使用。
 *
 * 已移除 `user-process-register`：它映射到 `POST /api/sessions`，而守护进程的
 * SessionsController **只有 @Get()**，该请求恒 404。会话身份现由 WS 建连时
 * 下发的 `session-established` 承担，HTTP 侧不需要再注册一次。
 */

import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { readDaemonEndpoint } from '../../features/daemon-endpoint.js'

export const daemonEE = new EventEmitter()

let ws: WebSocket | null = null
let isConnected = false

/**
 * 本连接的会话 id —— 由守护进程在 WS 建连后以 `session-established` 下发。
 *
 * 它是任务「归属」的依据：启动任务时声明 `owner = session:<id>`，会话断开时
 * 守护进程据此回收。此前服务端自己生成、不下发，客户端无从声明归属，
 * 于是每个任务都落到 detached，「会话消失 ⇒ 任务停止」这条不变式在生产里从不生效。
 */
let sessionId: string | null = null

/** 等待 `session-established` 的上限；超时则按无归属继续，不把界面卡死。 */
const HANDSHAKE_TIMEOUT_MS = 3_000

/** 当前会话 id；尚未建连或已断开时为 null。 */
export function getSessionId(): string | null {
  return sessionId
}

/**
 * 打开与守护进程的连接。
 *
 * 新版只需建立 WebSocket `/events` 连接；fetch 请求是无状态的，
 * 不需要「先建立通道再发消息」的前置——但为了与旧 API 语义对齐，
 * 这里仍在连接成功时 emit 'connect'，失败时 reject。
 */
export async function connectToDaemon(): Promise<void> {
  if (isConnected && ws?.readyState === WebSocket.OPEN) {
    return
  }

  const endpoint = readDaemonEndpoint()
  if (!endpoint) {
    throw new Error('守护进程未启动（锁文件不存在或损坏）')
  }

  const url = endpoint.endpoint.replace('http://', 'ws://') + '/events'
  const token = endpoint.token

  sessionId = null

  // 上一次失败/超时的 socket 可能还挂着 close/error 监听；先关掉再建新的，
  // 并且所有回调都按 socket 身份过滤，避免旧连接的 close 把新连接清成 null。
  if (ws) {
    try {
      ws.close()
    } catch {
      // 已关闭
    }
    ws = null
    isConnected = false
  }

  return new Promise<void>((resolve, reject) => {
    let settled = false
    const connectTimeout = setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new Error('连接守护进程 WebSocket 超时'))
      }
    }, 5_000)

    const socket = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` }
    })
    ws = socket
    const isCurrentSocket = () => ws === socket

    /**
     * 完成建连。
     *
     * 关键：**等到握手帧到手才算连上**，而不是 WS 'open' 就算。
     *
     * `session-established` 是 open 之后的一帧，若在 open 时就 resolve，调用方
     * 紧接着发 start-worker 时 sessionId 可能还是 null——任务于是悄悄落到
     * detached，归属失效。这正是本次要修的那类问题，不能在修它的过程中重新引入。
     *
     * 握手兜底：连上了但迟迟等不到握手帧（对端是旧版守护进程）时，
     * 不要把界面卡死——照常 resolve，只是没有 sessionId（按 detached 处理）。
     */
    const finishConnect = (): void => {
      if (settled) return
      settled = true
      clearTimeout(connectTimeout)
      clearTimeout(handshakeTimeout)
      isConnected = true
      daemonEE.emit('connect')
      resolve()
    }

    let handshakeTimeout: ReturnType<typeof setTimeout> | undefined

    socket.on('open', () => {
      if (!isCurrentSocket()) return
      handshakeTimeout = setTimeout(() => {
        console.warn('[connect-to-daemon] 未收到 session-established，按无归属继续')
        finishConnect()
      }, HANDSHAKE_TIMEOUT_MS)
      handshakeTimeout.unref?.()
    })

    socket.on('message', (raw) => {
      if (!isCurrentSocket()) return
      try {
        const message = JSON.parse(raw.toString())
        if (message?.type === 'session-established' && typeof message.sessionId === 'string') {
          sessionId = message.sessionId
          finishConnect()
        }
        daemonEE.emit('message', message)
      } catch (err) {
        console.error('[connect-to-daemon] 解析守护进程消息失败:', err)
      }
    })

    socket.on('error', (err) => {
      if (!isCurrentSocket()) return
      // EventEmitter 的 'error' 事件没有监听者时会**直接抛成未捕获异常**。启动阶段
      // mainWindow 还没创建、监听器不在，若此时锁文件指向已退出的实例（ECONNREFUSED），
      // 这里会把整个进程打崩，连 launchDaemon 的拉起兜底都执行不到。所以先判监听者。
      if (daemonEE.listenerCount('error') > 0) {
        daemonEE.emit('error', err)
      }
      if (!settled) {
        settled = true
        clearTimeout(connectTimeout)
        clearTimeout(handshakeTimeout)
        reject(err)
      }
    })

    socket.on('close', () => {
      if (!isCurrentSocket()) return
      const wasConnected = isConnected
      isConnected = false
      ws = null
      sessionId = null
      if (wasConnected) {
        daemonEE.emit('close')
      }
    })
  })
}


/**
 * 向守护进程发消息。
 *
 * 旧 JSONL 协议把所有消息统一走一条管道，daemon 端按 `type` 字段
 * 分发。新版把不同 type 映射到对应的 HTTP endpoint：
 *
 *   ping                    → GET  /healthz
 *   start-worker            → POST /api/tasks
 *   stop-worker             → POST /api/tasks/:workerId/stop
 *   get-status              → GET  /api/tasks
 *   check-should-exit       → GET  /api/tasks/:workerId/check-should-exit
 *   worker-screenshot       → POST /api/tasks/:workerId/screenshot
 *   worker-to-gui-message  → POST /api/tasks/:workerId/gui-message
 *
 * `needCallback: true` 时返回 HTTP 响应体；否则返回 undefined。
 * 保持旧签名兼容——旧代码的 `_callbackUuid` 配对被 HTTP 天然取代。
 */
export async function sendToDaemon(
  message: Record<string, unknown>,
  opts: { needCallback?: boolean; timeout?: number } = {}
): Promise<unknown> {
  const { needCallback = false, timeout } = opts
  const endpoint = readDaemonEndpoint()
  if (!endpoint) {
    console.error('[sendToDaemon] 守护进程不可达（锁文件缺失）')
    return undefined
  }

  const controller = new AbortController()
  const timer = timeout ? setTimeout(() => controller.abort(), timeout) : null

  try {
    const req = mapMessageToRequest(message, endpoint.endpoint)
    if (!req) {
      console.warn('[sendToDaemon] 未知消息 type:', message.type)
      return undefined
    }

    const res = await fetch(req.url, {
      method: req.method,
      headers: {
        Authorization: `Bearer ${endpoint.token}`,
        ...(req.body ? { 'Content-Type': 'application/json' } : {})
      },
      body: req.body ? JSON.stringify(req.body) : undefined,
      signal: controller.signal
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`守护进程返回 HTTP ${res.status}: ${text}`)
    }

    if (!needCallback) {
      return undefined
    }
    return await res.json().catch(() => undefined)
  } catch (err) {
    if (needCallback) {
      throw err
    }
    console.error('[sendToDaemon] 请求失败:', err)
    return undefined
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/** 旧 API：关闭连接 */
export function closeDaemonClient(): void {
  if (ws) {
    ws.close()
    ws = null
    isConnected = false
    sessionId = null
  }
}

// ─── 内部：消息 type → HTTP 路由 ──────────────────────────────────────

/**
 * 全部已映射的消息 type —— 单一事实来源。
 *
 * 契约测试据此断言「每一条都覆盖到了」：新增一条映射却忘了验证对端是否存在，
 * 测试会直接报「有 type 未被覆盖」。`user-process-register` 指向一个不存在的
 * 端点却一路绿灯，就是因为当时没有任何东西把「映射表」和「测试」绑在一起。
 */
export const MAPPED_MESSAGE_TYPES = [
  'ping',
  'get-status',
  'start-worker',
  'stop-worker',
  'check-should-exit',
  'worker-screenshot',
  'worker-to-gui-message',
  'worker-heartbeat',
  'request-sage-time-skip',
  'check-sage-time-skip',
  'get-sage-time-state'
] as const

interface MappedRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  url: string
  body?: Record<string, unknown>
}

function mapMessageToRequest(
  msg: Record<string, unknown>,
  baseUrl: string
): MappedRequest | null {
  const type = msg.type as string | undefined
  if (!type) return null
  const workerId = msg.workerId as string | undefined

  switch (type) {
    case 'ping':
      return { method: 'GET', url: `${baseUrl}/healthz` }

    case 'get-status':
      return { method: 'GET', url: `${baseUrl}/api/tasks` }

    case 'start-worker': {
      const { workerId, command, args, env, persistent } = msg as {
        workerId: string
        command: string
        args: string[]
        env?: Record<string, string>
        persistent?: boolean
      }
      // 声明归属：本会话名下。守护进程据此在会话断开时回收该任务
      // （对齐重构前的行为——旧实现按 socket 记账，socket 关闭即 stopWorker）。
      // 拿不到 sessionId（理论上不该发生：调用方都在 connectToDaemon 之后）时
      // 不带 owner，守护进程按 detached 处理——宁可任务多活着，也不要莫名其妙被杀。
      const owner = sessionId ? `session:${sessionId}` : undefined
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks`,
        body: { workerId, command, args, env, owner, persistent }
      }
    }

    case 'stop-worker':
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/stop`
      }

    case 'check-should-exit':
      return {
        method: 'GET',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/check-should-exit`
      }

    case 'worker-heartbeat':
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/heartbeat`
      }

    case 'request-sage-time-skip':
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/sage-time/skip`
      }

    case 'check-sage-time-skip':
      return {
        method: 'GET',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/sage-time/skip-requested`
      }

    case 'get-sage-time-state':
      return {
        method: 'GET',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/sage-time/state`
      }

    case 'worker-screenshot': {
      const { data } = msg as {
        data: { screenshot: string; screenshotAt?: number; pageUrl?: string | null }
      }
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/screenshot`,
        body: { screenshot: data.screenshot }
      }
    }

    case 'worker-to-gui-message': {
      const { data } = msg
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks/${encodeURIComponent(workerId ?? '')}/gui-message`,
        body: { data }
      }
    }

    default:
      return null
  }
}
