/**
 * 守护进程客户端 — P8 重写版。
 *
 * 旧实现走 Unix socket / named pipe + JSONL（split2 按行分割 + _callbackUuid 配对）。
 * 新版走 daemon 的 HTTP REST + WebSocket 事件通道：
 *
 *   请求-响应（ping / start-worker / stop-worker / get-status /
 *   user-process-register / check-should-exit / worker-screenshot /
 *   worker-to-gui-message）→ HTTP fetch
 *
 *   守护进程推送（worker-exited / status / worker-to-gui-message 广播）
 *   → WebSocket `/events`
 *
 * 对外 API（connectToDaemon / sendToDaemon / daemonEE / closeDaemonClient）
 * 保持不变，12 个消费者无需改动。
 */

import { EventEmitter } from 'node:events'
import { WebSocket } from 'ws'
import { readDaemonEndpoint } from '../../features/daemon-endpoint.js'

export const daemonEE = new EventEmitter()

let ws: WebSocket | null = null
let isConnected = false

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

  return new Promise<void>((resolve, reject) => {
    let settled = false
    const connectTimeout = setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new Error('连接守护进程 WebSocket 超时'))
      }
    }, 5_000)

    ws = new WebSocket(url, {
      headers: { Authorization: `Bearer ${token}` }
    })

    ws.on('open', () => {
      if (settled) return
      settled = true
      clearTimeout(connectTimeout)
      isConnected = true
      daemonEE.emit('connect')
      resolve()
    })

    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(raw.toString())
        daemonEE.emit('message', message)
      } catch (err) {
        console.error('[connect-to-daemon] 解析守护进程消息失败:', err)
      }
    })

    ws.on('error', (err) => {
      daemonEE.emit('error', err)
      if (!settled) {
        settled = true
        clearTimeout(connectTimeout)
        reject(err)
      }
    })

    ws.on('close', () => {
      wasConnected = isConnected
      isConnected = false
      ws = null
      if (wasConnected) {
        daemonEE.emit('close')
      }
    })
  })
}

let wasConnected = false

/**
 * 向守护进程发消息。
 *
 * 旧 JSONL 协议把所有消息统一走一条管道，daemon 端按 `type` 字段
 * 分发。新版把不同 type 映射到对应的 HTTP endpoint：
 *
 *   ping                    → GET  /healthz
 *   user-process-register   → POST /api/sessions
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
  }
}

// ─── 内部：消息 type → HTTP 路由 ──────────────────────────────────────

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

    case 'user-process-register':
      return { method: 'POST', url: `${baseUrl}/api/sessions` }

    case 'get-status':
      return { method: 'GET', url: `${baseUrl}/api/tasks` }

    case 'start-worker': {
      const { workerId, command, args, env } = msg as {
        workerId: string
        command: string
        args: string[]
        env?: Record<string, string>
      }
      return {
        method: 'POST',
        url: `${baseUrl}/api/tasks`,
        body: { workerId, command, args, env }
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
