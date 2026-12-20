import { afterEach, describe, expect, it } from 'vitest'
import { WebSocketServer } from 'ws'
import { connectDaemonSession, createExitCache } from './session.js'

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

async function waitFor(predicate: () => boolean, timeoutMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  return false
}

describe('createExitCache', () => {
  it('同 workerId 覆盖为最近一次，clear 后消失', () => {
    let now = 1_000
    const cache = createExitCache({ now: () => now })
    cache.record({ workerId: 'w', code: 'FIRST', at: now })
    now += 100
    cache.record({ workerId: 'w', code: 'SECOND', at: now })
    expect(cache.get('w')).toMatchObject({ code: 'SECOND' })
    cache.clear('w')
    expect(cache.get('w')).toBeNull()
  })

  it('TTL 过期后不再返回', () => {
    let now = 1_000
    const cache = createExitCache({ now: () => now, ttlMs: 1_000 })
    cache.record({ workerId: 'w', code: 'OLD', at: now })
    now += 999
    expect(cache.get('w')?.code).toBe('OLD')
    now += 2
    expect(cache.get('w')).toBeNull()
  })

  it('超过上限时淘汰最久未更新的记录', () => {
    let now = 1_000
    const cache = createExitCache({ now: () => now, maxEntries: 2 })
    cache.record({ workerId: 'a', code: 'A', at: now })
    now += 1
    cache.record({ workerId: 'b', code: 'B', at: now })
    now += 1
    cache.record({ workerId: 'c', code: 'C', at: now })
    expect(cache.size).toBe(2)
    expect(cache.get('a')).toBeNull()
    expect(cache.get('b')?.code).toBe('B')
    expect(cache.get('c')?.code).toBe('C')
  })
})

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

  it('握手后继续消费 worker-exited，并按 workerId 缓存退出原因', async () => {
    const port = await startServer((socket) => {
      socket.send(JSON.stringify({ type: 'session-established', sessionId: 'sess-2' }))
      socket.send(
        JSON.stringify({
          type: 'worker-exited',
          workerId: 'geekAutoStartWithBossMain',
          taskId: 'task-1',
          reason: {
            code: 'BROWSER_LAUNCH_FAILED',
            message: '浏览器初始化反复失败',
            detail: { attempts: 3 }
          },
          restarting: false
        })
      )
    })

    const session = await connectDaemonSession({
      endpoint: `http://127.0.0.1:${port}`,
      token: 't'
    })

    expect(
      await waitFor(() => session.getLastExit('geekAutoStartWithBossMain') !== null)
    ).toBe(true)
    expect(session.getLastExit('geekAutoStartWithBossMain')).toMatchObject({
      workerId: 'geekAutoStartWithBossMain',
      taskId: 'task-1',
      code: 'BROWSER_LAUNCH_FAILED',
      message: '浏览器初始化反复失败',
      detail: { attempts: 3 },
      restarting: false
    })

    session.clearLastExit('geekAutoStartWithBossMain')
    expect(session.getLastExit('geekAutoStartWithBossMain')).toBeNull()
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
