import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { TaskManagerService, type WorkerInfo } from './task-manager.service.js'
import * as shared from '../shared/state.js'

/**
 * 「任务是怎么没的」决定「要不要重启」——用真实子进程把这条链路走一遍。
 *
 * 起因：用户从系统任务管理器结束自动开聊的 worker 进程，守护进程把它记成了
 * 「正常退出」且不重启。实测发现根子在 Electron：**主进程收到 SIGTERM 时，
 * 即使没有任何处理函数，也会走 Chromium 的优雅关闭并以退出码 0 退出**
 * （`kill -TERM` 一个空的 Electron 进程，实测 exit code=0 signal=null）。
 * 于是从退出码上看，「被杀死」与「正常跑完」完全一样；而守护进程把
 * 未上报的退出码 0 记作「正常退出」、不重启。
 *
 * 唯一能分开两者的是退出码本身，所以 worker 在「不是自己决定的退出」时必须以非 0 退出，
 * 并且（规范要求）先上报原因。真实 worker 靠入口的 `before-quit` 守卫做到这两点，
 * **不认具体信号**（见 `ui/src/main/utils/unexpected-quit-guard.ts`，那里有实测对照）。
 * 本文件的傀儡**不上报**，只模拟退出码这一半；「先上报再退出」那一半由
 * `task-exit-report.integration.test.ts` 用真实端点覆盖。
 * 这里用傀儡进程固定住守护进程这一侧的契约：非 0 / 无退出码 ⇒ 异常并重启，
 * 退出码 0 ⇒ 正常；用户停止压过一切退出码。
 */

const workers = (shared as unknown as { workers: Map<string, WorkerInfo> }).workers

/** 被终止时以非 0 退出（取 143 只是个具体值）：修复后的 worker 的行为 */
const PUPPET_EXIT_143 =
  "process.on('SIGTERM', () => process.exit(143)); setInterval(() => {}, 1000)"
/** 被终止时以 0 退出：修复前的 worker（以及没有守卫的 Electron）的行为 */
const PUPPET_EXIT_0 = "process.on('SIGTERM', () => process.exit(0)); setInterval(() => {}, 1000)"
/** 不处理 SIGTERM：被信号直接杀死（退出码 null） */
const PUPPET_NO_HANDLER = 'setInterval(() => {}, 1000)'

interface ExitedEvent {
  type: 'worker-exited'
  workerId: string
  code: number | null
  signal: string | null
  reason?: { code: string }
  restarting: boolean
}

let svc: TaskManagerService
let events: Array<Record<string, unknown>>

beforeEach(() => {
  workers.clear()
  events = []
  svc = new TaskManagerService()
  svc.setBroadcast((msg) => events.push(msg as Record<string, unknown>))
})

afterEach(async () => {
  for (const f of readyFiles.splice(0)) fs.rmSync(f, { force: true })
  // 先停掉所有还活着的傀儡，免得测试之间互相串
  for (const id of [...workers.keys()]) {
    svc.stopTask(id)
  }
  await new Promise((r) => setTimeout(r, 300))
  workers.clear()
})

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 傀儡先执行完初始化（例如注册 SIGTERM 处理函数）再写就绪文件，测试等到它再发信号。
 *
 * 不等的话，SIGTERM 会抢在处理函数注册之前到达（node 启动要几十毫秒），
 * 进程被默认处置直接杀死、退出码为 null——测到的就不是处理函数的行为了。
 * （这个坑我已经踩过一次：首版断言退出码 143，拿到的是 null。）
 * 注意不能先写就绪文件再注册处理函数：文件写出后父进程可能立刻发信号，
 * 仍会落在「写文件成功」与「注册处理函数」之间（macOS arm64 CI 上偶发 code=null）。
 */
const readyFiles: string[] = []
async function start(workerId: string, puppet: string) {
  const readyFile = path.join(os.tmpdir(), `ggr-puppet-ready-${process.pid}-${workerId}-${Date.now()}`)
  readyFiles.push(readyFile)
  const result = await svc.startTask({
    workerId,
    command: process.execPath,
    args: ['-e', `${puppet}; require('fs').writeFileSync(${JSON.stringify(readyFile)}, '1')`],
    owner: 'detached'
  })
  const deadline = Date.now() + 5000
  while (!fs.existsSync(readyFile)) {
    if (Date.now() > deadline) throw new Error(`傀儡 ${workerId} 没有就绪`)
    await new Promise((r) => setTimeout(r, 20))
  }
  return result
}

async function waitFor<T>(pick: () => T | undefined, timeoutMs = 6000): Promise<T> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const v = pick()
    if (v !== undefined) return v
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('等待超时')
}

const exitedEvent = (workerId: string) =>
  events.find((e) => e.type === 'worker-exited' && e.workerId === workerId) as ExitedEvent | undefined

const pidOf = (workerId: string) => workers.get(workerId)?.process.pid

/** 等到该 worker 被重启成了新进程（pid 变了） */
async function waitForRestart(workerId: string, oldPid: number) {
  return waitFor(() => {
    const p = pidOf(workerId)
    return p !== undefined && p !== oldPid ? p : undefined
  }, 7000)
}

// Windows 的 process.kill 不是 POSIX 信号：TerminateProcess 不会执行 SIGTERM 处理函数，
// 也拿不到 143 / SIGKILL 这类退出码。这条路径只能在 POSIX 上验证。
describe.skipIf(process.platform === 'win32')('外部终止任务进程（系统任务管理器 / kill）', () => {
  it('**SIGTERM + 以 143 退出 → 异常退出，并自动重启**（修复后的 worker）', async () => {
    await start('w143', PUPPET_EXIT_143)
    const oldPid = pidOf('w143')!

    process.kill(oldPid, 'SIGTERM') // 等价于任务管理器里的「退出」

    const ev = await waitFor(() => exitedEvent('w143'))
    expect(ev.code).toBe(143)
    expect(ev.reason?.code).toBe('UNREPORTED_CRASH')
    expect(ev.restarting).toBe(true)

    const newPid = await waitForRestart('w143', oldPid)
    expect(newPid).not.toBe(oldPid)
  }, 15_000)

  it('**SIGKILL（强制结束）→ 异常退出，并自动重启**', async () => {
    await start('wkill', PUPPET_NO_HANDLER)
    const oldPid = pidOf('wkill')!

    process.kill(oldPid, 'SIGKILL')

    const ev = await waitFor(() => exitedEvent('wkill'))
    expect(ev.code).toBeNull()
    expect(ev.signal).toBe('SIGKILL')
    expect(ev.reason?.code).toBe('UNREPORTED_CRASH')
    expect(ev.restarting).toBe(true)
    expect(await waitForRestart('wkill', oldPid)).not.toBe(oldPid)
  }, 15_000)

  /**
   * 反面对照：这是修复前的 worker 的行为，也是未处理 SIGTERM 的 Electron 的行为。
   * 它**钉住的是守护进程这一侧的契约**——未上报的退出码 0 就是「正常退出」。
   * 所以 worker 绝不能在被杀死时以 0 退出；一旦有人把 SIGTERM 处理改回 exit(0)，
   * 用户就会重新看到「被杀死却显示正常退出、也不重启」。
   */
  it('退出码 0 且未上报 → 被记为正常退出、不重启（所以 worker 被杀时绝不能以 0 退出）', async () => {
    await start('w0', PUPPET_EXIT_0)
    const oldPid = pidOf('w0')!

    process.kill(oldPid, 'SIGTERM')

    const ev = await waitFor(() => exitedEvent('w0'))
    expect(ev.code).toBe(0)
    expect(ev.reason?.code).toBe('NORMAL')
    expect(ev.restarting).toBe(false)

    await new Promise((r) => setTimeout(r, 2600))
    expect(pidOf('w0'), '正常退出不应被重启').toBeUndefined()
  }, 15_000)
})

/**
 * 摸鱼运行态跨自动重启保留：用户要求「计数/倒计时不因 worker 重启清零」。
 * daemon 只在内存里传递，用户重新启动任务（`startTask`）视为新一次运行。
 */
describe('摸鱼运行态跨自动重启保留', () => {
  const sageState = {
    enabled: true,
    opTimes: 100,
    pauseMinute: 15,
    recordedOpCount: 40,
    totalEnabledTimes: 1,
    phase: 'counting',
    sageTimeEndAt: null
  }

  it('自动重启后的新任务登记带着上一份快照', async () => {
    await start('wsage', 'setTimeout(() => process.exit(1), 1200)')
    const oldPid = pidOf('wsage')!

    svc.relayGuiMessage('wsage', { type: 'sage-time-state', state: sageState })
    expect(svc.getSageTimeState('wsage')).toMatchObject({ recordedOpCount: 40 })

    const newPid = await waitForRestart('wsage', oldPid)
    expect(newPid).not.toBe(oldPid)
    // 新 worker 启动时会来取这份快照续上计数/倒计时
    expect(svc.getSageTimeState('wsage')).toMatchObject({ recordedOpCount: 40 })
  }, 20_000)

  it('用户重新启动任务不携带上一轮快照（新一次运行从 0 开始）', async () => {
    await start('wnew-sage', PUPPET_NO_HANDLER)
    svc.relayGuiMessage('wnew-sage', { type: 'sage-time-state', state: sageState })

    svc.stopTask('wnew-sage')
    await waitFor(() => exitedEvent('wnew-sage'))
    await new Promise((r) => setTimeout(r, 2600))

    await start('wnew-sage', PUPPET_NO_HANDLER)
    expect(svc.getSageTimeState('wnew-sage')).toBeNull()
  }, 20_000)
})

describe('用户主动停止：不受退出码影响', () => {
  it('**无论以什么码退出，用户停止一律是 USER_STOPPED 且不重启**', async () => {
    await start('wstop', PUPPET_EXIT_143)
    const oldPid = pidOf('wstop')!

    svc.stopTask('wstop')

    const ev = await waitFor(() => exitedEvent('wstop'))
    // 143 在「外部终止」那条里意味着重启；在这里必须被「用户停止」压过去
    expect(ev.reason?.code).toBe('USER_STOPPED')
    expect(ev.restarting).toBe(false)

    await new Promise((r) => setTimeout(r, 2600))
    expect(pidOf('wstop'), '用户停止后不应被重启').toBeUndefined()
    expect(oldPid).toBeGreaterThan(0)
  }, 15_000)
})

describe('失能回收（KI-23）之后应当重启', () => {
  it('**被判失去响应而回收 → TASK_UNRESPONSIVE，且确实重启了**', async () => {
    await start('wzombie', PUPPET_EXIT_143)
    const oldPid = pidOf('wzombie')!

    await svc.reclaimUnresponsiveTask('wzombie')

    const ev = await waitFor(() => exitedEvent('wzombie'))
    expect(ev.reason?.code).toBe('TASK_UNRESPONSIVE')
    // 广播里说「会重启」，就必须真的重启——此前广播与行为对不上
    expect(ev.restarting).toBe(true)
    expect(await waitForRestart('wzombie', oldPid)).not.toBe(oldPid)
  }, 20_000)
})

describe('崩溃循环熔断（无人值守）', () => {
  /**
   * 预置「短命运行」历史。
   *
   * 必须在 `start()` **之后**写：`startTask` 会把该 worker 的历史清零
   * （一次新的启动是新的意图），先写会被它抹掉。
   */
  const seedShortRuns = (workerId: string, count: number) => {
    const now = Date.now()
    ;(svc as unknown as { shortRunTimestamps: Map<string, number[]> }).shortRunTimestamps.set(
      workerId,
      Array.from({ length: count }, () => now)
    )
  }

  it('短命重启达到阈值 → 不再重启，并以 RESTART_LIMIT_EXCEEDED 收尾', async () => {
    // 傀儡自己以 1 退出（非 0 ⇒ UNREPORTED_CRASH、可重启），并且延迟一下，
    // 留出「start 返回后再预置历史」的窗口。
    await start('wloop', 'setTimeout(() => process.exit(1), 1200)')
    seedShortRuns('wloop', 9)

    const ev = await waitFor(() => exitedEvent('wloop'), 8000)
    expect(ev.code).toBe(1)
    expect(ev.reason?.code).toBe('RESTART_LIMIT_EXCEEDED')
    expect(ev.restarting).toBe(false)

    await new Promise((r) => setTimeout(r, 2600))
    expect(pidOf('wloop'), '熔断后不应再被拉起来').toBeUndefined()
  }, 20_000)

  it('用户主动停止优先于熔断', async () => {
    await start('wstop-breaker', PUPPET_EXIT_143)
    seedShortRuns('wstop-breaker', 12)

    svc.stopTask('wstop-breaker')

    const ev = await waitFor(() => exitedEvent('wstop-breaker'))
    expect(ev.reason?.code).toBe('USER_STOPPED')
    expect(ev.restarting).toBe(false)
  }, 15_000)
})
