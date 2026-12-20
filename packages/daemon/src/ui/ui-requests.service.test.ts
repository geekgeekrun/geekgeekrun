/**
 * 2.5-2.7 UiRequestsService 集成测试
 *
 * 不使用 vi.mock（vitest 的 hoisting 有时会跟 worker/NestJS 模块缓存冲突），
 * 而是 override UiRequestsService.spawnFn 属性——service 内部通过 this.spawnFn
 * 调用 spawn，单测可以直接替换成 fake。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { UiRequestsService } from './ui-requests.service.js'
import { UI_ENTRY_ARGS_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'
import type { ChildProcess } from 'node:child_process'

function setupElectron() {
  Object.defineProperty(process.versions, 'electron', { value: 'v1', configurable: true })
}

/** 等待 spawnUiAndWait 内部的 mkdtemp/writeFile 走完并注册 listener */
const FLUSH = () => new Promise((r) => setTimeout(r, 10))

/**
 * 等到挂起请求数达到期望值。
 *
 * 用它替代「睡 10ms 然后假定注册已完成」——后者在整轮测试并发跑、机器有负载时
 * 并不成立，表现为 leader/follower 这组用例偶发失败（本文件上一次改动的提交信息
 * 里就写着「flaky test」）。按条件等待是确定性的，慢一点也只是多轮询几次。
 */
async function waitForPending(
  svc: { pendingCount(): number },
  expected: number,
  timeoutMs = 2000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (svc.pendingCount() !== expected) {
    if (Date.now() > deadline) {
      throw new Error(`等待 pendingCount=${expected} 超时，实际 ${svc.pendingCount()}`)
    }
    await new Promise((r) => setTimeout(r, 5))
  }
}

function makeFakeChildProcess() {
  const handlers: Record<string, Array<(args: unknown[]) => void>> = {}
  const stdinWrites: string[] = []
  const fake: any = {
    pid: Math.floor(Math.random() * 100000) + 10000,
    killed: false,
    killedSignal: undefined as NodeJS.Signals | undefined,
    stdin: {
      write(chunk: string) { stdinWrites.push(chunk) },
      end() {},
      destroy() {},
      writableEnded: false
    },
    stdinWrites,
    on(event: string, h: (args: unknown[]) => void) {
      ;(handlers[event] ||= []).push(h)
      return fake
    },
    once(event: string, h: (args: unknown[]) => void) {
      ;(handlers[event] ||= []).push(h)
      return fake
    },
    off() { return fake },
    emit(event: string, ...args: unknown[]) {
      for (const h of handlers[event] || []) h(...args)
    },
    kill(signal?: NodeJS.Signals) {
      fake.killed = true
      fake.killedSignal = signal
      fake.emit('exit', null, signal ?? 'SIGTERM')
      return true
    }
  }
  return fake as unknown as ChildProcess & {
    killed: boolean
    killedSignal?: NodeJS.Signals
    stdinWrites: string[]
  }
}

describe('UiRequestsService integration', () => {
  // 派生 UI 需要界面进程按约定传入口参数。这里取打包模式的取值（显式空数组），
  // 它与「没人设置」是两回事——后者会抛错，见本文件末尾那组用例。
  let savedEntryArgs: string | undefined
  beforeEach(() => {
    savedEntryArgs = process.env[UI_ENTRY_ARGS_ENV_KEY]
    process.env[UI_ENTRY_ARGS_ENV_KEY] = '[]'
  })
  afterEach(() => {
    if (savedEntryArgs === undefined) delete process.env[UI_ENTRY_ARGS_ENV_KEY]
    else process.env[UI_ENTRY_ARGS_ENV_KEY] = savedEntryArgs
  })

  // ─── 2.5 请求挂起直到界面进程退出 ───

  it('2.5.1 exit(code=0) resolve with exitCode & signal=null', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'messageBox', ownerTaskId: 't1' })

    // 等 async spawn 流程（mkdtemp + writeFile）走完
    await waitForPending(svc, 1)

    // exit 前 promise 不 resolve
    let resolved = false
    void pending.then(() => { resolved = true })
    await FLUSH()
    expect(resolved).toBe(false)

    fake.emit('exit', 0, null)
    const result = await pending
    expect(result).toEqual({ exitCode: 0, signal: null })
    expect(svc.pendingCount()).toBe(0)
  })

  it('2.5.2 exit(code=1) means user cancel', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 1)
    fake.emit('exit', 1, null)
    expect(await pending).toEqual({ exitCode: 1, signal: null })
    expect(svc.pendingCount()).toBe(0)
  })

  it('2.5.3 exit(null, SIGTERM) means signal kill', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'messageBox' })
    // 等到请求真的登记上再 emit——用固定 10ms 睡眠在整轮并发跑时不够，
    // exit 事件会早于 handler 挂载，pending 永远不 resolve（表现为 5s 超时）
    await waitForPending(svc, 1)
    fake.emit('exit', null, 'SIGTERM')
    expect(await pending).toEqual({ exitCode: null, signal: 'SIGTERM' })
    expect(svc.pendingCount()).toBe(0)
  })

  // ─── 2.6 孤儿处置 ───

  it('2.6.1 killByOwner kills all children of same owner', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fakes: any[] = []
    ;(svc as any).spawnFn = () => {
      const f = makeFakeChildProcess()
      fakes.push(f)
      return f
    }

    void svc.spawnUiAndWait({ mode: 'messageBox', ownerTaskId: 'owner-X' })
    void svc.spawnUiAndWait({ mode: 'browserAssistant', ownerTaskId: 'owner-X' })

    // 等两次 async spawn 走完
    await waitForPending(svc, 2)

    svc.killByOwner('owner-X')
    expect(fakes[0].killed).toBe(true)
    expect(fakes[1].killed).toBe(true)

    // kill() 内部会 emit exit，所以 promise 应该已经 resolve
    await FLUSH()
    expect(svc.pendingCount()).toBe(0)
  })

  it('2.6.2 killByOwner only kills matching owner', async () => {
    setupElectron()
    const svc = new UiRequestsService()

    // 预创建两个 fake，按 mode 映射——避免并发 mkdtemp 导致 spawnFn
    // 调用顺序不确定而产生的错位
    const fA = makeFakeChildProcess() as any
    const fB = makeFakeChildProcess() as any
    ;(svc as any).spawnFn = (_argv0: string, args: string[]) => {
      const mode = args.find((a: string) => a.startsWith('--mode='))?.split('=')[1]
      return mode === 'm' ? fA : fB
    }

    void svc.spawnUiAndWait({ mode: 'm', ownerTaskId: 'A' })
    void svc.spawnUiAndWait({ mode: 'c', ownerTaskId: 'B' })
    await waitForPending(svc, 2)

    svc.killByOwner('A')
    expect(fA.killed).toBe(true)
    expect(fB.killed).toBe(false)
  })

  it('2.6.3 killByOwner skips ownerless requests', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    void svc.spawnUiAndWait({ mode: 'm' }) // 无 owner
    await waitForPending(svc, 1)
    svc.killByOwner('ghost')
    expect(fake.killed).toBe(false)
  })

  // ─── 2.7 界面进程先退 → 请求正常收尾 ───

  it('2.7.1 child normal exit leaves no dangling requests', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'm', ownerTaskId: 'ow' })
    await waitForPending(svc, 1)
    fake.emit('exit', 0, null)
    const result = await pending
    expect(result.exitCode).toBe(0)
    expect(svc.pendingCount()).toBe(0)
  })

  it('2.7.2 child error rejects promise cleanly', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'm' })
    await waitForPending(svc, 1)
    fake.emit('error', new Error('spawn ENOENT'))
    await expect(pending).rejects.toThrow('spawn ENOENT')
    expect(svc.pendingCount()).toBe(0)
  })

  // ─── AbortSignal（HTTP 请求断开）→ 杀子进程 + reject ───

  it('AbortSignal abort kills child and rejects request', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const controller = new AbortController()
    const pending = svc.spawnUiAndWait({ mode: 'm' }, controller.signal)
    await waitForPending(svc, 1)

    expect(fake.killed).toBe(false)
    controller.abort()

    await expect(pending).rejects.toThrow(/aborted/)
    expect(fake.killed).toBe(true)
    expect(svc.pendingCount()).toBe(0)
  })

  // ─── isRunningInElectron 守卫 ───

  it('non-Electron environment throws immediately', async () => {
    Object.defineProperty(process.versions, 'electron', {
      value: undefined,
      configurable: true
    })
    try {
      const svc = new UiRequestsService()
      await expect(svc.spawnUiAndWait({ mode: 'm' })).rejects.toThrow(/不在 Electron/)
    } finally {
      setupElectron()
    }
  })

  // ─── 6.3 同 mode 重启动 → 不 spawn 新进程，发 focus 信号 ───

  it('6.3.1 同 mode 第二次请求不 spawn，发 focus 信号 + 挂为 follower', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fakes: any[] = []
    ;(svc as any).spawnFn = () => {
      const f = makeFakeChildProcess()
      fakes.push(f)
      return f
    }

    // 第一次：spawn 进程 A
    void svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 1)
    expect(fakes.length).toBe(1)

    // 第二次：同 mode → 不应再 spawn
    void svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 2) // leader + follower
    expect(fakes.length).toBe(1) // spawnFn 没再被调
    expect(svc.hasAliveByMode('cookieAssistant')).toBe(true)

    // daemon 通过 stdin 发了 focus 信号
    const focusPayload = JSON.stringify({ type: 'focus' })
    expect(fakes[0].stdinWrites.some((w: string) => w.includes(focusPayload))).toBe(true)
  })

  it('6.3.2 leader exit 时 follower 一起 resolve', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const leader = svc.spawnUiAndWait({ mode: 'm' })
    await waitForPending(svc, 1)

    const follower = svc.spawnUiAndWait({ mode: 'm' })
    await waitForPending(svc, 2)

    fake.emit('exit', 0, null)
    const r1 = await leader
    const r2 = await follower
    expect(r1).toEqual({ exitCode: 0, signal: null })
    expect(r2).toEqual({ exitCode: 0, signal: null }) // follower 跟着 leader resolve
    expect(svc.pendingCount()).toBe(0)
  })

  it('6.3.3 follower abort 不影响 leader 继续等', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const leader = svc.spawnUiAndWait({ mode: 'm' })
    await waitForPending(svc, 1)

    const followerCtrl = new AbortController()
    const follower = svc.spawnUiAndWait({ mode: 'm' }, followerCtrl.signal)
    await waitForPending(svc, 2)

    // follower 自己断开 → 只 reject 自己，leader 不受影响
    followerCtrl.abort()
    await expect(follower).rejects.toThrow(/aborted/)

    // leader 还挂着
    fake.emit('exit', 0, null)
    const r = await leader
    expect(r.exitCode).toBe(0)
  })

  it('6.3.4 killByOwner 杀 leader 连带 reject follower', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    // leader 归 owner-A，follower 归 owner-B
    void svc.spawnUiAndWait({ mode: 'm', ownerTaskId: 'A' })
    await waitForPending(svc, 1)
    // 接住 follower 的 rejection，避免污染后续 test
    const follower = svc.spawnUiAndWait({ mode: 'm', ownerTaskId: 'B' })
    void follower.catch(() => {})
    await waitForPending(svc, 2)

    // killByOwner('A') 杀 leader，follower 跟着 reject
    svc.killByOwner('A')
    await FLUSH()
    expect(fake.killed).toBe(true)
    expect(svc.pendingCount()).toBe(0)
  })

  it('6.3.5 不同 mode 各自独立 spawn', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fakes: any[] = []
    ;(svc as any).spawnFn = (_a: string, args: string[]) => {
      const mode = args.find((x: string) => x.startsWith('--mode='))?.split('=')[1]
      const f = makeFakeChildProcess()
      fakes.push(f)
      return f
    }

    // spawnUiAndWait 有 await mkdtemp，注册完成前不能假定进程已 spawn；
    // 用 pendingCount 而非固定睡眠来等待。
    void svc.spawnUiAndWait({ mode: 'messageBox' })
    await waitForPending(svc, 1)

    void svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 2)

    // 同 mode → follower（此时 leader messageBox 应该已 alive）
    void svc.spawnUiAndWait({ mode: 'messageBox' })
    await waitForPending(svc, 3)

    expect(fakes.length).toBe(2) // messageBox 1 个 + cookieAssistant 1 个
    // messageBox 的 fake 被发了 1 次 focus（follower 请求触发）
    const mbFocuses = fakes[0].stdinWrites.filter((w: string) => w.includes('focus'))
    expect(mbFocuses.length).toBe(1)
  })

  // ─── 4.7 结果回传两条路 ───

  it('4.7.1 UI 进程正常 exit → broadcastResult 被调，发起方 HTTP 响应也拿到', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const broadcasts: any[] = []
    svc.setBroadcast((msg) => broadcasts.push(msg))

    const p = svc.spawnUiAndWait({ mode: 'messageBox', ownerTaskId: 'task-1' })
    await waitForPending(svc, 1)

    fake.emit('exit', 0, null)
    const r = await p

    // 发起方那条路：HTTP 挂起响应拿到了
    expect(r).toEqual({ exitCode: 0, signal: null })

    // 主界面广播那条路：事件通道也收到了
    expect(broadcasts.length).toBe(1)
    expect(broadcasts[0]).toEqual({
      type: 'ui-request-result',
      mode: 'messageBox',
      ownerTaskId: 'task-1',
      exitCode: 0,
      signal: null
    })
  })

  it('4.7.2 follower 不单独 broadcast（跟 leader 共用一次）', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const broadcasts: any[] = []
    svc.setBroadcast((msg) => broadcasts.push(msg))

    // 必须按条件等，不能睡固定 10ms。整轮并发跑、机器有负载时，第二次 spawn
    // 可能还没登记成 follower，exit 就到了——它于是变成自己的 leader，
    // broadcast 从 1 次变成 2 次。本文件上一次改动就是在修同一类 flake。
    void svc.spawnUiAndWait({ mode: 'c', ownerTaskId: 'A' })
    await waitForPending(svc, 1)
    void svc.spawnUiAndWait({ mode: 'c', ownerTaskId: 'B' })
    await waitForPending(svc, 2)

    fake.emit('exit', 1, null)
    await FLUSH()

    // 只有 leader exit 时 broadcast 一次——follower 不单独触发
    expect(broadcasts.length).toBe(1)
    expect(broadcasts[0].exitCode).toBe(1)
    expect(broadcasts[0].ownerTaskId).toBe('A') // leader 的 owner
  })

  // ─── 入口参数约定（开发模式下派生出空壳 Electron 的那个 bug） ───

  it('开发模式：入口路径被放在 --mode 之前传给 argv', async () => {
    setupElectron()
    process.env[UI_ENTRY_ARGS_ENV_KEY] = JSON.stringify(['/abs/app/root'])
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    let seenArgs: string[] = []
    ;(svc as any).spawnFn = (_cmd: string, args: string[]) => {
      seenArgs = args
      return fake
    }

    const pending = svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 1)
    fake.emit('exit', 0, null)
    await pending

    expect(seenArgs[0]).toBe('/abs/app/root')
    expect(seenArgs).toContain('--mode=cookieAssistant')
  })

  it('打包模式：显式空数组 → 不传入口路径，argv 直接从 --mode 开始', async () => {
    setupElectron()
    process.env[UI_ENTRY_ARGS_ENV_KEY] = '[]'
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    let seenArgs: string[] = []
    ;(svc as any).spawnFn = (_cmd: string, args: string[]) => {
      seenArgs = args
      return fake
    }

    const pending = svc.spawnUiAndWait({ mode: 'messageBox' })
    await waitForPending(svc, 1)
    fake.emit('exit', 0, null)
    await pending

    expect(seenArgs[0]).toBe('--mode=messageBox')
  })

  it('**没人设置时拒绝派生**——而不是弹出 Electron 自带的欢迎页', async () => {
    setupElectron()
    delete process.env[UI_ENTRY_ARGS_ENV_KEY]
    const svc = new UiRequestsService()
    let spawned = false
    ;(svc as any).spawnFn = () => {
      spawned = true
      return makeFakeChildProcess()
    }

    await expect(svc.spawnUiAndWait({ mode: 'cookieAssistant' })).rejects.toThrow(
      /缺少 GEEKGEEKRUN_UI_ENTRY_ARGS/
    )
    expect(spawned).toBe(false)
    expect(svc.pendingCount()).toBe(0)
  })

  // ─── 可选超时（无人值守：界面进程一直不结束时的唯一出口） ───

  it('超时终止子进程并以 timedOut 返回', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'cookieAssistant', timeoutMs: 20 })
    await waitForPending(svc, 1)

    const result = await pending
    expect(fake.killed).toBe(true)
    expect(fake.killedSignal).toBe('SIGTERM')
    expect(result).toEqual({ exitCode: null, signal: 'SIGTERM', timedOut: true })
    expect(svc.pendingCount()).toBe(0)
  })

  it('未超时前界面进程正常结束 → 结果不带 timedOut，且定时器已清掉', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'cookieAssistant', timeoutMs: 60 })
    await waitForPending(svc, 1)
    fake.emit('exit', 0, null)

    expect(await pending).toEqual({ exitCode: 0, signal: null })
    // 等到超过原超时时间：若定时器没清掉，这里会二次 resolve/kill
    await new Promise((r) => setTimeout(r, 80))
    expect(fake.killed).toBe(false)
    expect(svc.pendingCount()).toBe(0)
  })

  it('follower 不单独计时——不因自身超时杀掉并非它派生的进程', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const leader = svc.spawnUiAndWait({ mode: 'cookieAssistant' })
    await waitForPending(svc, 1)
    const follower = svc.spawnUiAndWait({ mode: 'cookieAssistant', timeoutMs: 20 })
    await waitForPending(svc, 2)

    // 超过 follower 的超时时间：进程仍活着，两个请求都还挂着
    await new Promise((r) => setTimeout(r, 50))
    expect(fake.killed).toBe(false)
    expect(svc.pendingCount()).toBe(2)

    fake.emit('exit', 0, null)
    const [leaderResult, followerResult] = await Promise.all([leader, follower])
    expect(leaderResult).toEqual({ exitCode: 0, signal: null })
    expect(followerResult).toEqual(leaderResult)
  })
})
