/**
 * launchDaemon / ensureDaemonReady 的派生契约测试。
 *
 * 两件事：
 * 1. 守护进程被拉起时，入口参数有没有真的传过去。
 * 2. 守护进程被强杀 / 崩溃后（锁文件还在、端口已死），ensureDaemonReady
 *    会不会探活并重新拉起，以及并发查询是否共享同一次拉起。
 *
 * 第 1 条此前是断的——daemon 侧读 `GEEKGEEKRUN_APP_PATH`、缺失就回落成空数组，
 * 而那个变量从来没有任何写入方。打包模式恰好不需要入口路径，所以 E2E 全绿；
 * 只有开发模式下派生出的 Electron 没有 app，弹出它自带的欢迎页。
 * 「两侧各自都有测试、中间那根线没人测」就是这个形状。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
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

vi.mock('@geekgeekrun/utils/runtime-dir.mjs', () => ({
  getRuntimeFolderPath: () => '/tmp/geekgeekrun-test-home'
}))

const fetchMock = vi.hoisted(() => vi.fn())

/** 每个用例都重新加载模块：ensureDaemonReady 的节流 / 单飞状态在模块作用域里 */
let mod: typeof import('./launch-daemon')

function fakeChild() {
  return { stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, kill: vi.fn() }
}

/** 取 spawn 调用里传给子进程的 env */
function spawnedEnv(): Record<string, string> {
  return spawn.mock.calls[0][2].env
}

beforeEach(async () => {
  vi.resetModules()
  electronApp.appPath = '/abs/app/root'
  electronApp.version = '9.9.9'
  spawn.mockReset()
  connectToDaemon.mockReset()
  getReLaunchEntryArgs.mockReset()
  readDaemonEndpoint.mockReset()
  fetchMock.mockReset()

  mod = await import('./launch-daemon')

  spawn.mockReturnValue(fakeChild())
  // 第一次 connectToDaemon 失败 → 走拉起分支；拉起后那次成功
  connectToDaemon.mockRejectedValueOnce(new Error('no daemon')).mockResolvedValue(undefined)
  getReLaunchEntryArgs.mockReturnValue([])
  readDaemonEndpoint.mockReturnValue({ endpoint: 'http://127.0.0.1:1', token: 't' })
  fetchMock.mockResolvedValue({ ok: true })
  vi.stubGlobal('fetch', fetchMock)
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

    // 不能省略：守护进程要靠「写了空数组」与「压根没写」区分
    // 「打包模式本就不需要」和「派生链路没装配好」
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
    // 第一次 fetch 是 ensure 的探活，失败；随后是 waitForDaemonReady 的探活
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
