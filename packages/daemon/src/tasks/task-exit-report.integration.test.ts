import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { bootstrapDaemonService, type DaemonServiceHandle } from '../index.js'

/**
 * 「被终止前先上报原因」——真实守护进程、真实 HTTP 端点、真实的 `reportExitReason`。
 *
 * 规范（`daemon-service`「退出原因上报与合成」）要求任务在自行退出前 MUST 先上报。
 * 任务进程被外部终止时，worker 入口的守卫（`ui/src/main/utils/unexpected-quit-guard.ts`）
 * 会先上报 `TERMINATED_EXTERNALLY` 再以非 0 退出。守卫本身依赖 Electron，不进单测；
 * 这里用一个傀儡进程做同样的事（收到 SIGTERM → 上报 → 以 1 退出），
 * 钉住**守护进程收到这条上报之后怎么处理**：
 *
 * - 外部终止 ⇒ 结论是「被外部终止」（**上报的**，不是合成的），可重启，确实重启；
 * - 用户停止 ⇒ 结论仍是 USER_STOPPED，不重启——压过任务的任何上报。
 */

// ESM import() 只接受 URL；Windows 绝对路径（D:\...）会被当成协议，必须用 file://
const REPORT_MODULE = new URL('../../../utils/exit-report.mjs', import.meta.url).href

const started: DaemonServiceHandle[] = []
const tempDirs: string[] = []

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-report-test-'))
  tempDirs.push(dir)
  const handle = await bootstrapDaemonService({
    version: '0.0.0-test',
    lockFilePath: path.join(dir, 'run', 'daemon.lock'),
    keepAlive: true
  })
  started.push(handle)
  return { handle, dir }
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

const api = (h: DaemonServiceHandle, p: string, init: RequestInit = {}) =>
  fetch(`http://127.0.0.1:${h.port}${p}`, {
    ...init,
    headers: {
      authorization: `Bearer ${h.token}`,
      'content-type': 'application/json',
      ...(init.headers ?? {})
    }
  })

interface Exited {
  type: 'worker-exited'
  workerId: string
  reason?: { code: string; source: string }
  restarting: boolean
}

/** 建一条事件连接并收集全部广播 */
function collect(h: DaemonServiceHandle): { messages: Array<Record<string, unknown>>; ws: WebSocket } {
  const messages: Array<Record<string, unknown>> = []
  const ws = new WebSocket(`ws://127.0.0.1:${h.port}/events`, {
    headers: { authorization: `Bearer ${h.token}` }
  })
  ws.on('message', (raw) => messages.push(JSON.parse(raw.toString())))
  return { messages, ws }
}

async function waitFor<T>(pick: () => T | undefined | false, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const v = pick()
    if (v) return v
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('等待超时')
}

async function taskInfo(h: DaemonServiceHandle, workerId: string) {
  const res = await api(h, '/api/tasks')
  const body = (await res.json()) as { workers: Array<{ workerId: string; pid?: number; taskId: string }> }
  return body.workers.find((w) => w.workerId === workerId)
}

/** 收到 SIGTERM 就先上报「被外部终止」，再以 1 退出——守卫要做的事 */
function reportingPuppet(readyFile: string) {
  return `
    import fs from 'node:fs'
    import { reportExitReason } from ${JSON.stringify(REPORT_MODULE)}
    process.on('SIGTERM', async () => {
      await reportExitReason({ code: 'TERMINATED_EXTERNALLY' })
      process.exit(1)
    })
    // 重启出的新实例可能在测试收尾、临时目录已删之后才跑到这一行，别让它为此报错
    try { fs.writeFileSync(${JSON.stringify(readyFile)}, '1') } catch {}
    setInterval(() => {}, 1000)
  `
}

async function startPuppet(h: DaemonServiceHandle, dir: string, workerId: string) {
  const readyFile = path.join(dir, `${workerId}.ready`)
  const res = await api(h, '/api/tasks', {
    method: 'POST',
    body: JSON.stringify({
      workerId,
      command: process.execPath,
      args: ['--input-type=module', '-e', reportingPuppet(readyFile)],
      // exit-report.mjs 靠运行时目录找锁文件——指向本测试的守护进程
      env: { GEEKGEEKRUN_HOME: dir }
    })
  })
  expect(res.status).toBe(202)
  // 等傀儡真的装好了 SIGTERM 处理函数再发信号
  await waitFor(() => fs.existsSync(readyFile))
}

describe('被终止前先上报原因', () => {
  // Windows 的 process.kill 直接 TerminateProcess，不会触发傀儡的 SIGTERM 处理函数，
  // 因此「先上报再退出」只能在 POSIX 上验证。
  it.skipIf(process.platform === 'win32')(
    '**外部终止：结论是「被外部终止」（上报的），可重启，并确实重启**',
    async () => {
    const { handle, dir } = await boot()
    const { messages, ws } = collect(handle)
    await startPuppet(handle, dir, 'wreport')
    const before = (await taskInfo(handle, 'wreport'))!

    process.kill(before.pid!, 'SIGTERM') // 等价于任务管理器里的「退出」

    const exited = await waitFor(
      () => messages.find((m) => m.type === 'worker-exited' && m.workerId === 'wreport') as Exited | undefined
    )
    expect(exited.reason?.code).toBe('TERMINATED_EXTERNALLY')
    // 关键：source 是 reported——说明守护进程**收到并采纳了**任务的上报，而不是自己合成的
    expect(exited.reason?.source).toBe('reported')
    expect(exited.restarting).toBe(true)

    // 确实重启成了新实例
    let newTask: Awaited<ReturnType<typeof taskInfo>>
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      newTask = await taskInfo(handle, 'wreport')
      if (newTask && newTask.taskId !== before.taskId) break
      await new Promise((r) => setTimeout(r, 100))
    }
    expect(newTask!.taskId).not.toBe(before.taskId)
    ws.close()
  }, 30_000)

  it('**用户停止：仍是 USER_STOPPED，不重启**——压过任务的任何上报', async () => {
    const { handle, dir } = await boot()
    const { messages, ws } = collect(handle)
    await startPuppet(handle, dir, 'wstop2')

    const res = await api(handle, '/api/tasks/wstop2/stop', { method: 'POST' })
    expect(res.status).toBeLessThan(300)

    const exited = await waitFor(
      () => messages.find((m) => m.type === 'worker-exited' && m.workerId === 'wstop2') as Exited | undefined
    )
    expect(exited.reason?.code).toBe('USER_STOPPED')
    expect(exited.restarting).toBe(false)

    await new Promise((r) => setTimeout(r, 2600))
    expect(await taskInfo(handle, 'wstop2'), '用户停止后不应被重启').toBeUndefined()
    ws.close()
  }, 30_000)
})
