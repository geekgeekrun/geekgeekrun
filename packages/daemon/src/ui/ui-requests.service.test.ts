/**
 * 2.5-2.7 UiRequestsService 集成测试
 *
 * 不使用 vi.mock（vitest 的 hoisting 有时会跟 worker/NestJS 模块缓存冲突），
 * 而是 override UiRequestsService.spawnFn 属性——service 内部通过 this.spawnFn
 * 调用 spawn，单测可以直接替换成 fake。
 */
import { describe, it, expect } from 'vitest'
import { UiRequestsService } from './ui-requests.service.js'
import type { ChildProcess } from 'node:child_process'

function setupElectron() {
  Object.defineProperty(process.versions, 'electron', { value: 'v1', configurable: true })
}

/** 等待 spawnUiAndWait 内部的 mkdtemp/writeFile 走完并注册 listener */
const FLUSH = () => new Promise((r) => setTimeout(r, 10))

function makeFakeChildProcess() {
  const handlers: Record<string, Array<(args: unknown[]) => void>> = {}
  const fake: any = {
    pid: Math.floor(Math.random() * 100000) + 10000,
    killed: false,
    killedSignal: undefined as NodeJS.Signals | undefined,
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
  return fake as unknown as ChildProcess & { killed: boolean; killedSignal?: NodeJS.Signals }
}

describe('UiRequestsService integration', () => {
  // ─── 2.5 请求挂起直到界面进程退出 ───

  it('2.5.1 exit(code=0) resolve with exitCode & signal=null', async () => {
    setupElectron()
    const svc = new UiRequestsService()
    const fake = makeFakeChildProcess()
    ;(svc as any).spawnFn = () => fake

    const pending = svc.spawnUiAndWait({ mode: 'messageBox', ownerTaskId: 't1' })

    // 等 async spawn 流程（mkdtemp + writeFile）走完
    await FLUSH()
    expect(svc.pendingCount()).toBe(1)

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
    await FLUSH()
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
    await FLUSH()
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
    await FLUSH()
    expect(svc.pendingCount()).toBe(2)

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
    await FLUSH()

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
    await FLUSH()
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
    await FLUSH()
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
    await FLUSH()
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
    await FLUSH()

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
})
