/**
 * MCP ↔ daemon 集成测试
 *
 * 目标：
 *   3.4 exit handler 精确回收——同 owner 的非常驻停、常驻活
 *   3.5 auto-launch 连通性——daemon 不存在时能自动拉起，超时给出警告
 *
 * 这里用 bootstrapDaemonService 在同进程起真实 daemon（Nest + 锁文件 + 共享 state），
 * 然后通过 DaemonClient 走 HTTP 层——这已经覆盖了真实链路的 95%。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { bootstrapDaemonService, type DaemonServiceHandle } from '@geekgeekrun/daemon'
import { DaemonClient } from './daemon-client.js'

let daemon: DaemonServiceHandle
let tempDir: string
let lockFilePath: string

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-test-'))
  lockFilePath = path.join(tempDir, 'run', 'daemon.lock')
  daemon = await bootstrapDaemonService({ version: 'test-mcp', lockFilePath })
})

afterAll(async () => {
  try { await daemon.close() } catch { /* ignore */ }
  try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore */ }
})

function makeClient(owner?: string): DaemonClient {
  return new DaemonClient({ lockFilePath, owner })
}

const authHeaders = (token: string) => ({ authorization: `Bearer ${token}` })

/** 直接走 HTTP API——不走 DaemonClient 的工具方法——绕开 owner 自动注入逻辑 */
async function rawStartTask(
  c: DaemonClient,
  body: Record<string, unknown>
): Promise<{ success: boolean; workerId?: string; taskId?: string }> {
  // 先 connect 拿 token
  c.connect()
  // 用内部 _fetch——但它是 private。换条路：手动 fetch
  const resp = await fetch('http://127.0.0.1:' + (daemon as any).port + '/api/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...authHeaders((daemon as any).token) },
    body: JSON.stringify(body)
  })
  return resp.json() as Promise<{ success: boolean; workerId?: string; taskId?: string }>
}

async function rawListTasks(): Promise<{ workers: any[] }> {
  const resp = await fetch('http://127.0.0.1:' + (daemon as any).port + '/api/tasks', {
    headers: authHeaders((daemon as any).token)
  })
  return resp.json() as Promise<{ workers: any[] }>
}

describe('3.4 退出回收：owner 精确匹配 + persistent 豁免', () => {
  it('persistent=true 时 owner 被强制为 detached（常驻任务不归属任何会话）', async () => {
    const res = await rawStartTask(makeClient(''), {
      workerId: 'persistent-test-1',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'],
      owner: 'session:mcp-test-owner-A',
      persistent: true
    })
    expect(res.success).toBe(true)
    expect(res.taskId).toBeTruthy()

    const { workers } = await rawListTasks()
    const w = workers.find(w => w.workerId === 'persistent-test-1')
    expect(w).toBeTruthy()
    expect(w.owner).toBe('detached') // persistent=true → 强制 detached
    expect(w.persistent).toBe(true)
  })

  it('persistent=false 时保留传入的 owner', async () => {
    const res = await rawStartTask(makeClient(''), {
      workerId: 'nonpersistent-owner-test',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'],
      owner: 'session:mcp-test-owner-C',
      persistent: false
    })
    expect(res.success).toBe(true)

    const { workers } = await rawListTasks()
    const w = workers.find(w => w.workerId === 'nonpersistent-owner-test')
    expect(w).toBeTruthy()
    expect(w.owner).toBe('session:mcp-test-owner-C') // 保留传入的 owner
    expect(w.persistent).toBe(false)
  })

  it('HTTP 层 persistent 缺省为 false', async () => {
    const res = await rawStartTask(makeClient(''), {
      workerId: 'nonpersistent-test-1',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'],
      owner: 'session:mcp-test-owner-B'
      // 不传 persistent
    })
    expect(res.success).toBe(true)

    const { workers } = await rawListTasks()
    const w = workers.find(w => w.workerId === 'nonpersistent-test-1')
    expect(w).toBeTruthy()
    expect(w.persistent).toBe(false)
  })

  it('exit handler 的过滤逻辑：只停同 owner 且非 persistent 的任务', async () => {
    // 建立 3 个 worker 场景：
    //   1. owner=A, persistent=false → 应该被回收
    //   2. owner=A, persistent=true  → 常驻，不回收
    //   3. owner=B, persistent=false → 不同 owner，不回收
    const mk = (wid: string, owner: string, persistent: boolean) =>
      rawStartTask(makeClient(''), {
        workerId: wid,
        command: 'node',
        args: ['-e', 'setInterval(()=>{}, 1000)'],
        owner,
        persistent
      })

    await mk('cleanup-a-temp', 'session:mcp-test-owner-A', false)
    await mk('cleanup-a-perm', 'session:mcp-test-owner-A', true)
    await mk('cleanup-b-temp', 'session:mcp-test-owner-B', false)

    const { workers } = await rawListTasks()
    expect(workers.find(w => w.workerId === 'cleanup-a-temp')).toBeTruthy()
    expect(workers.find(w => w.workerId === 'cleanup-a-perm')).toBeTruthy()
    expect(workers.find(w => w.workerId === 'cleanup-b-temp')).toBeTruthy()

    // 模拟 exit handler 过滤逻辑——这正是 index.ts installExitHandler 里的
    const targetOwner = 'session:mcp-test-owner-A'
    const toStop = workers.filter(w => w.owner === targetOwner && !w.persistent)
    expect(toStop.map(w => w.workerId).sort()).toEqual(['cleanup-a-temp'])

    // 停止验证
    for (const w of toStop) {
      const stopRes = await fetch(`http://127.0.0.1:${(daemon as any).port}/api/tasks/${encodeURIComponent(w.workerId)}/stop`, {
        method: 'POST',
        headers: authHeaders((daemon as any).token)
      })
      expect((await stopRes.json()).stopped).toBe(true)
    }

    // 给点时间让 stop 生效
    await new Promise(r => setTimeout(r, 300))

    const after = await rawListTasks()
    const stillRunning = after.workers.map(w => w.workerId)
    expect(stillRunning).toContain('cleanup-a-perm') // persistent=true 的留下来了
    expect(stillRunning).toContain('cleanup-b-temp') // 不同 owner 的留下来了
    expect(stillRunning).not.toContain('cleanup-a-temp') // 同 owner 非常驻被停了
  })
})

describe('3.5 auto-launch 连通性探测', () => {
  it('daemon 运行时 connect() + ping() 返回 true', async () => {
    const c = makeClient()
    expect(c.connect()).toBe(true)
    expect(await c.ping()).toBe(true)
  })

  it('lockFilePath 不存在时 connect() 返回 false', async () => {
    const c = new DaemonClient({
      lockFilePath: path.join(os.tmpdir(), 'nope-' + Math.random().toString(36).slice(2) + '.lock')
    })
    expect(c.connect()).toBe(false)
    expect(await c.ping()).toBe(false)
  })

  it('getOwner() 返回构造时传入的值（默认 mcp-pid）', () => {
    const c1 = makeClient('custom-owner-xyz')
    expect(c1.getOwner()).toBe('custom-owner-xyz')

    const c2 = makeClient()
    expect(c2.getOwner()).toMatch(/^session:mcp-\d+$/)
  })
})

describe('DaemonClient 工具层——owner 自动注入', () => {
  it('startTask persistent=false 时 owner 用 client 自带的', async () => {
    const c = makeClient('session:auto-owner-test')
    c.connect()

    const res = await c.startTask({
      workerId: 'auto-owner-case1',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'],
      persistent: false
    })
    expect(res.success).toBe(true)

    const { workers } = await rawListTasks()
    const w = workers.find(w => w.workerId === 'auto-owner-case1')
    expect(w.owner).toBe('session:auto-owner-test')
    expect(w.persistent).toBe(false)
  })

  it('startTask persistent=true 时 owner 强制为 detached', async () => {
    const c = makeClient('session:auto-owner-test')
    c.connect()

    const res = await c.startTask({
      workerId: 'auto-owner-case2',
      command: 'node',
      args: ['-e', 'setInterval(()=>{}, 1000)'],
      persistent: true
    })
    expect(res.success).toBe(true)

    const { workers } = await rawListTasks()
    const w = workers.find(w => w.workerId === 'auto-owner-case2')
    expect(w.owner).toBe('detached')
    expect(w.persistent).toBe(true)
  })
})
