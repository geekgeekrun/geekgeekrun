import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'

/**
 * 归属不变式的端到端验证 —— 用真实 daemon + 真实 WS + 真实子进程。
 *
 * 为什么这组用例必须存在：`OwnershipRegistry` 本身单测齐全（assign/release/
 * takeAllOwnedBy 都有断言），但生产代码从来没有调用过 `takeAllOwnedBy`。
 * 「数据结构对」与「不变式成立」是两件事，只有从会话断开这一头打进去才测得到。
 */

const started: DaemonServiceHandle[] = []
const tempDirs: string[] = []

async function boot(): Promise<DaemonServiceHandle> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-own-test-'))
  tempDirs.push(dir)
  const handle = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(dir, 'run', 'daemon.lock'),
    keepAlive: true
  })
  started.push(handle)
  return handle
}

afterEach(async () => {
  while (started.length) {
    try {
      await started.pop()!.close()
    } catch {
      /* 已关 */
    }
  }
  while (tempDirs.length) {
    fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

/** 建一条事件连接，并等服务端下发 sessionId */
function openSession(h: DaemonServiceHandle): Promise<{ ws: WebSocket; sessionId: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${h.port}/events`, {
      headers: { authorization: `Bearer ${h.token}` }
    })
    const timer = setTimeout(() => reject(new Error('等待 session-established 超时')), 5000)
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString())
      if (msg.type === 'session-established') {
        clearTimeout(timer)
        resolve({ ws, sessionId: msg.sessionId })
      }
    })
    ws.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
  })
}

const api = (h: DaemonServiceHandle, p: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${h.port}${p}`, {
    ...init,
    headers: {
      authorization: `Bearer ${h.token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {})
    }
  })

/** 一个不会自己退出的傀儡任务 */
const IDLE_TASK = { command: process.execPath, args: ['-e', 'setInterval(() => {}, 1000)'] }

async function listWorkerIds(h: DaemonServiceHandle): Promise<string[]> {
  const res = await api(h, '/api/tasks')
  const body = (await res.json()) as { workers: Array<{ workerId: string }> }
  return body.workers.map((w) => w.workerId)
}

async function waitUntil(predicate: () => Promise<boolean>, timeoutMs = 8000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

describe('会话身份下发', () => {
  it('建连后服务端主动下发 session-established + sessionId', async () => {
    const h = await boot()
    const { ws, sessionId } = await openSession(h)
    expect(sessionId).toMatch(/^[0-9a-f-]{36}$/)
    ws.close()
  })

  it('两条连接拿到不同的 sessionId', async () => {
    const h = await boot()
    const a = await openSession(h)
    const b = await openSession(h)
    expect(a.sessionId).not.toBe(b.sessionId)
    a.ws.close()
    b.ws.close()
  })
})

describe('归属不变式：owner 消失 ⇒ 其名下 task 停止', () => {
  it('会话断开，其名下的任务被回收', async () => {
    const h = await boot()
    const { ws, sessionId } = await openSession(h)

    const res = await api(h, '/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ workerId: 'owned-by-session', ...IDLE_TASK, owner: `session:${sessionId}` })
    })
    expect(res.status).toBe(202)
    expect(await listWorkerIds(h)).toContain('owned-by-session')

    ws.close()

    const gone = await waitUntil(async () => !(await listWorkerIds(h)).includes('owned-by-session'))
    expect(gone, '会话断开后其名下任务应当被停止').toBe(true)
  })

  it('常驻任务不随会话消亡', async () => {
    const h = await boot()
    const { ws, sessionId } = await openSession(h)

    await api(h, '/api/tasks', {
      method: 'POST',
      body: JSON.stringify({
        workerId: 'persistent-task',
        ...IDLE_TASK,
        owner: `session:${sessionId}`,
        persistent: true
      })
    })
    await api(h, '/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ workerId: 'session-task', ...IDLE_TASK, owner: `session:${sessionId}` })
    })
    expect(await listWorkerIds(h)).toEqual(
      expect.arrayContaining(['persistent-task', 'session-task'])
    )

    ws.close()

    const sessionTaskGone = await waitUntil(
      async () => !(await listWorkerIds(h)).includes('session-task')
    )
    expect(sessionTaskGone, '非常驻任务应被回收').toBe(true)
    expect(await listWorkerIds(h), '常驻任务 MUST NOT 因会话断开而停止').toContain(
      'persistent-task'
    )

    await api(h, '/api/tasks/persistent-task/stop', { method: 'POST' })
  })

  it('会话断开只影响自己名下的任务', async () => {
    const h = await boot()
    const a = await openSession(h)
    const b = await openSession(h)

    await api(h, '/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ workerId: 'task-of-a', ...IDLE_TASK, owner: `session:${a.sessionId}` })
    })
    await api(h, '/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ workerId: 'task-of-b', ...IDLE_TASK, owner: `session:${b.sessionId}` })
    })

    a.ws.close()

    const aGone = await waitUntil(async () => !(await listWorkerIds(h)).includes('task-of-a'))
    expect(aGone).toBe(true)
    expect(await listWorkerIds(h), '不得连坐其它会话名下的任务').toContain('task-of-b')

    b.ws.close()
  })
})
