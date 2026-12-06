/**
 * launchDaemon / 启动状态协调器的契约测试。
 *
 * 覆盖：
 * 1. 派生守护进程时入口参数与环境变量是否真的传过去；
 * 2. 启动前锁分类（无响应 / 陈旧锁）、失败注入与结果对象；
 * 3. 重试与强制重启的安全边界（身份不匹配不杀、锁不属于自己不清）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DAEMON_APP_VERSION_ENV_KEY,
  UI_ENTRY_ARGS_ENV_KEY
} from '@geekgeekrun/protocol/spawn-contract.mjs'

/** 可变的 app 替身：开发模式与打包模式只差 app.getAppPath() 的返回值 */
const electronApp = vi.hoisted(() => ({
  appPath: '/abs/app/root',
  version: '9.9.9'
}))
vi.mock('electron', () => ({
  app: {
    getAppPath: () => electronApp.appPath,
    getVersion: () => electronApp.version
  }
}))

const spawn = vi.hoisted(() => vi.fn())
vi.mock('child_process', () => ({ spawn }))

const connectToDaemon = vi.hoisted(() => vi.fn())
vi.mock('./connect-to-daemon', () => ({ connectToDaemon }))

const getReLaunchEntryArgs = vi.hoisted(() => vi.fn())
vi.mock('../../utils/relaunch-args', () => ({ getReLaunchEntryArgs }))

const readDaemonEndpoint = vi.hoisted(() => vi.fn())
vi.mock('../../features/daemon-endpoint', () => ({ readDaemonEndpoint }))

const isProcessAlive = vi.hoisted(() => vi.fn())
const readProcessStartTime = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/utils/process-identity.mjs', () => ({
  isProcessAlive,
  readProcessStartTime
}))

const runtimeHome = vi.hoisted(() => ({ value: '' }))
vi.mock('@geekgeekrun/utils/runtime-dir.mjs', () => ({
  getRuntimeFolderPath: () => runtimeHome.value
}))

const fetchMock = vi.hoisted(() => vi.fn())

let mod: typeof import('./launch-daemon')
let tempDir = ''

function fakeChild(pid = 424242) {
  const handlers = new Map<string, Array<(...args: unknown[]) => void>>()
  return {
    pid,
    exitCode: null,
    stdout: { on: vi.fn() },
    stderr: { on: vi.fn() },
    on: vi.fn(),
    once: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
      handlers.set(event, [...(handlers.get(event) ?? []), cb])
    }),
    kill: vi.fn(),
    emit(event: string, ...args: unknown[]) {
      for (const cb of handlers.get(event) ?? []) {
        cb(...args)
      }
    }
  }
}

function spawnedEnv(): Record<string, string> {
  return spawn.mock.calls[0][2].env
}

function writeLock(lock: {
  pid: number
  port?: number
  token?: string
  startedAt?: number
}): string {
  const runDir = path.join(tempDir, 'run')
  fs.mkdirSync(runDir, { recursive: true })
  const lockPath = path.join(runDir, 'daemon.lock')
  fs.writeFileSync(
    lockPath,
    JSON.stringify({
      port: 1,
      token: 'x'.repeat(32),
      startedAt: Date.now(),
      ...lock
    })
  )
  return lockPath
}

beforeEach(async () => {
  vi.resetModules()
  electronApp.appPath = '/abs/app/root'
  electronApp.version = '9.9.9'
  spawn.mockReset()
  connectToDaemon.mockReset()
  getReLaunchEntryArgs.mockReset()
  readDaemonEndpoint.mockReset()
  isProcessAlive.mockReset()
  readProcessStartTime.mockReset()
  fetchMock.mockReset()

  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-launch-test-'))
  runtimeHome.value = tempDir

  mod = await import('./launch-daemon')

  spawn.mockReturnValue(fakeChild())
  // 默认：第一次连接失败 → 走拉起；拉起后的连接成功
  connectToDaemon.mockRejectedValueOnce(new Error('no daemon')).mockResolvedValue(undefined)
  getReLaunchEntryArgs.mockReturnValue([])
  readDaemonEndpoint.mockReturnValue({ endpoint: 'http://127.0.0.1:1', token: 't' })
  fetchMock.mockResolvedValue({ ok: true })
  isProcessAlive.mockReturnValue(false)
  readProcessStartTime.mockReturnValue(null)
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  delete process.env.GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE
  vi.restoreAllMocks()
  if (tempDir) {
    fs.rmSync(tempDir, { recursive: true, force: true })
    tempDir = ''
  }
})

describe('launchDaemon 传给守护进程的入口参数', () => {
  it('开发模式：把绝对入口路径经环境变量交给守护进程', async () => {
    getReLaunchEntryArgs.mockReturnValue(['/abs/app/root'])

    await mod.launchDaemon()

    expect(spawnedEnv()[UI_ENTRY_ARGS_ENV_KEY]).toBe(JSON.stringify(['/abs/app/root']))
  })

  it('**打包模式也要写**，值为显式的空数组', async () => {
    getReLaunchEntryArgs.mockReturnValue([])

    await mod.launchDaemon()

    expect(spawnedEnv()[UI_ENTRY_ARGS_ENV_KEY]).toBe('[]')
  })

  it('以 Node 模式直接运行守护进程包自己的入口', async () => {
    await mod.launchDaemon()

    expect(spawn.mock.calls[0][0]).toBe(process.argv[0])
    expect(spawn.mock.calls[0][1]).toEqual([mod.resolveDaemonEntryScript()])
    expect(spawnedEnv().ELECTRON_RUN_AS_NODE).toBe('1')
    expect(spawnedEnv()[DAEMON_APP_VERSION_ENV_KEY]).toBe('9.9.9')
  })

  it('开发模式：入口在 app 根目录的 node_modules 软链下', async () => {
    electronApp.appPath = '/abs/app/root'

    await mod.launchDaemon()

    expect(spawn.mock.calls[0][1]).toEqual([
      path.join('/abs/app/root', 'node_modules', '@geekgeekrun', 'daemon', 'dist', 'index.js')
    ])
  })

  it('打包模式：入口在 app.asar 包内', async () => {
    electronApp.appPath = '/abs/resources/app.asar'

    await mod.launchDaemon()

    expect(spawn.mock.calls[0][1]).toEqual([
      path.join(
        '/abs/resources/app.asar',
        'node_modules',
        '@geekgeekrun',
        'daemon',
        'dist',
        'index.js'
      )
    ])
  })
})

describe('启动前锁分类', () => {
  it('锁指向存活且身份匹配的实例、healthz 不响应 → unresponsive，不 spawn、不删锁', async () => {
    const lockPath = writeLock({ pid: 4321, startedAt: Date.now() })
    isProcessAlive.mockReturnValue(true)
    readProcessStartTime.mockReturnValue(Date.now() - 1000)
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await mod.startDaemonForStartup()

    expect(result).toMatchObject({ ok: false, reason: 'unresponsive', canForce: true })
    expect(spawn).not.toHaveBeenCalled()
    expect(fs.existsSync(lockPath)).toBe(true)
  })

  it('身份无法核验 → unresponsive 但不允许强制重启', async () => {
    const lockPath = writeLock({ pid: 4321, startedAt: Date.now() })
    isProcessAlive.mockReturnValue(true)
    readProcessStartTime.mockReturnValue(null)
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))

    const result = await mod.startDaemonForStartup()

    expect(result).toMatchObject({ ok: false, reason: 'unresponsive', canForce: false })
    expect(spawn).not.toHaveBeenCalled()
    expect(fs.existsSync(lockPath)).toBe(true)
  })

  it('锁里的 pid 已死 → 视为陈旧锁，继续拉起', async () => {
    writeLock({ pid: 4321, startedAt: Date.now() })
    isProcessAlive.mockReturnValue(false)
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ ok: true })

    const result = await mod.startDaemonForStartup()

    expect(result.ok).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})

describe('失败早返回', () => {
  it('子进程提前退出 → spawn-exit（两次尝试后返回失败）', async () => {
    connectToDaemon.mockRejectedValue(new Error('no daemon'))
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    const children: Array<ReturnType<typeof fakeChild>> = []
    spawn.mockImplementation(() => {
      const child = fakeChild()
      children.push(child)
      return child
    })

    const resultPromise = mod.startDaemonForStartup()
    await vi.waitFor(() => expect(children.length).toBe(1))
    children[0].emit('exit', 1, null)
    await vi.waitFor(() => expect(children.length).toBe(2))
    children[1].emit('exit', 1, null)

    await expect(resultPromise).resolves.toMatchObject({
      ok: false,
      reason: 'spawn-exit'
    })
  })

  it('等满上限仍未就绪 → timeout', async () => {
    vi.useFakeTimers()
    connectToDaemon.mockRejectedValue(new Error('no daemon'))
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    spawn.mockImplementation(() => fakeChild())

    const resultPromise = mod.startDaemonForStartup()
    await vi.advanceTimersByTimeAsync(70_000)
    const result = await resultPromise

    expect(result).toMatchObject({ ok: false, reason: 'timeout' })
    vi.useRealTimers()
  })
})

describe('失败注入与重试', () => {
  it('once：第一次失败、重试成功', async () => {
    process.env.GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE = 'once'

    const first = await mod.startDaemonForStartup()
    expect(first.ok).toBe(false)
    expect(spawn).not.toHaveBeenCalled()

    const second = await mod.retryDaemonStartup()
    expect(second.ok).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('wait 共享已经得出的失败结论，不重复尝试', async () => {
    process.env.GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE = 'always'

    const first = await mod.startDaemonForStartup()
    const second = await mod.waitForStartupResult()

    expect(first).toEqual(second)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('并发启动只 spawn 一次', async () => {
    const [a, b] = await Promise.all([
      mod.startDaemonForStartup(),
      mod.waitForStartupResult()
    ])

    expect(a.ok).toBe(true)
    expect(b.ok).toBe(true)
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})

describe('强制重启', () => {
  it('身份匹配时终止无响应实例，删锁后重新拉起', async () => {
    const lockPath = writeLock({ pid: 4321, startedAt: Date.now() })
    isProcessAlive.mockReturnValue(true)
    readProcessStartTime.mockReturnValue(Date.now() - 1000)
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ ok: true })

    let alive = true
    const killSpy = vi.spyOn(process, 'kill').mockImplementation(() => {
      alive = false
      return true
    })
    isProcessAlive.mockImplementation(() => alive)

    const result = await mod.forceRestartDaemon()

    expect(result.ok).toBe(true)
    expect(killSpy).toHaveBeenCalledWith(4321, 'SIGTERM')
    expect(fs.existsSync(lockPath)).toBe(false)
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('进程号被复用（身份不匹配）时不杀、只清陈旧锁', async () => {
    writeLock({ pid: 4321, startedAt: Date.now() - 60_000 })
    isProcessAlive.mockReturnValue(true)
    readProcessStartTime.mockReturnValue(Date.now())
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ ok: true })
    const killSpy = vi.spyOn(process, 'kill')

    const result = await mod.forceRestartDaemon()

    expect(result.ok).toBe(true)
    expect(killSpy).not.toHaveBeenCalled()
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('进程拒绝退出 → 不删锁、不启动新实例', async () => {
    vi.useFakeTimers()
    const lockPath = writeLock({ pid: 4321, startedAt: Date.now() })
    isProcessAlive.mockReturnValue(true)
    readProcessStartTime.mockReturnValue(Date.now() - 1000)
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    vi.spyOn(process, 'kill').mockImplementation(() => true)

    const resultPromise = mod.forceRestartDaemon()
    await vi.advanceTimersByTimeAsync(10_000)
    const result = await resultPromise

    expect(result).toMatchObject({ ok: false, reason: 'unresponsive', canForce: true })
    expect(fs.existsSync(lockPath)).toBe(true)
    expect(spawn).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('ensureDaemonReady', () => {
  it('守护进程存活时只重连，不重复拉起', async () => {
    connectToDaemon.mockReset()
    connectToDaemon.mockResolvedValue(undefined)

    await mod.ensureDaemonReady()

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:1/healthz',
      expect.anything()
    )
    expect(connectToDaemon).toHaveBeenCalledTimes(1)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('锁文件指向已退出的守护进程时重新拉起', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ ok: true })

    await mod.ensureDaemonReady()

    expect(spawn).toHaveBeenCalledTimes(1)
    expect(connectToDaemon).toHaveBeenCalled()
  })

  it('并发查询共享同一次拉起', async () => {
    fetchMock.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValue({ ok: true })

    await Promise.all([mod.ensureDaemonReady(), mod.ensureDaemonReady()])

    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('拉起失败后短时间内不重复 spawn', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    spawn.mockImplementation(() => {
      throw new Error('spawn failed')
    })

    await expect(mod.ensureDaemonReady()).rejects.toThrow('spawn failed')
    const spawnCallsAfterFirst = spawn.mock.calls.length
    expect(spawnCallsAfterFirst).toBeGreaterThan(0)

    await expect(mod.ensureDaemonReady()).rejects.toThrow(/稍后重试/)
    expect(spawn.mock.calls.length).toBe(spawnCallsAfterFirst)
  })
})
