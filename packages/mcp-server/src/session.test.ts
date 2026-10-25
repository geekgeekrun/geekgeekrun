import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { connectDaemonSession } from './session.js'

let server: WebSocketServer | null = null

afterEach(async () => {
  if (server) {
    await new Promise<void>((resolve) => server!.close(() => resolve()))
    server = null
  }
})

/** 起一个只负责握手的假事件通道 */
async function startServer(
  onConnection: (socket: import('ws').WebSocket, req: import('node:http').IncomingMessage) => void
): Promise<number> {
  server = new WebSocketServer({ port: 0 })
  server.on('connection', (socket, req) => onConnection(socket, req))
  await new Promise<void>((resolve) => server!.once('listening', () => resolve()))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('no port')
  return address.port
}

describe('connectDaemonSession', () => {
  it('收到 session-established 后返回 owner=session:<id>，并带上 Bearer 令牌', async () => {
    let authHeader: string | undefined
    const port = await startServer((socket, req) => {
      authHeader = req.headers.authorization
      socket.send(JSON.stringify({ type: 'session-established', sessionId: 'sess-1' }))
    })

    const session = await connectDaemonSession({
      endpoint: `http://127.0.0.1:${port}`,
      token: 'tok-123'
    })

    expect(session.sessionId).toBe('sess-1')
    expect(session.owner).toBe('session:sess-1')
    expect(authHeader).toBe('Bearer tok-123')
    session.close()
  })

  it('只收到 open 没有握手帧时超时拒绝，不假装已归属', async () => {
    const port = await startServer(() => {
      // 故意不发 session-established
    })

    await expect(
      connectDaemonSession({ endpoint: `http://127.0.0.1:${port}`, token: 't', timeoutMs: 80 })
    ).rejects.toThrow(/超时/)
  })

  it('连接被拒绝时 reject，而不是静默成功', async () => {
    // 先占一个端口再关掉，拿到一个大概率没人监听的端口
    const probe = new WebSocketServer({ port: 0 })
    await new Promise<void>((resolve) => probe.once('listening', () => resolve()))
    const address = probe.address()
    const port = typeof address === 'object' && address ? address.port : 1
    await new Promise<void>((resolve) => probe.close(() => resolve()))

    await expect(
      connectDaemonSession({ endpoint: `http://127.0.0.1:${port}`, token: 't', timeoutMs: 500 })
    ).rejects.toBeTruthy()
  })
})
