/**
 * launchDaemon 的派生契约测试。
 *
 * 只盯一件事：**守护进程被拉起时，入口参数有没有真的传过去。**
 *
 * 这条此前是断的——daemon 侧读 `GEEKGEEKRUN_APP_PATH`、缺失就回落成空数组，
 * 而那个变量从来没有任何写入方。打包模式恰好不需要入口路径，所以 E2E 全绿；
 * 只有开发模式下派生出的 Electron 没有 app，弹出它自带的欢迎页。
 * 「两侧各自都有测试、中间那根线没人测」就是这个形状。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { UI_ENTRY_ARGS_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'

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

import { launchDaemon } from './launch-daemon'

function fakeChild() {
  return { stdout: { on: vi.fn() }, stderr: { on: vi.fn() }, kill: vi.fn() }
}

/** 取 spawn 调用里传给子进程的 env */
function spawnedEnv(): Record<string, string> {
  return spawn.mock.calls[0][2].env
}

beforeEach(() => {
  vi.clearAllMocks()
  spawn.mockReturnValue(fakeChild())
  // 第一次 connectToDaemon 失败 → 走拉起分支；拉起后那次成功
  connectToDaemon.mockRejectedValueOnce(new Error('no daemon')).mockResolvedValue(undefined)
  readDaemonEndpoint.mockReturnValue({ endpoint: 'http://127.0.0.1:1/', token: 't' })
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true })))
})

describe('launchDaemon 传给守护进程的入口参数', () => {
  it('开发模式：把绝对入口路径经环境变量交给守护进程', async () => {
    getReLaunchEntryArgs.mockReturnValue(['/abs/app/root'])

    await launchDaemon()

    expect(spawnedEnv()[UI_ENTRY_ARGS_ENV_KEY]).toBe(JSON.stringify(['/abs/app/root']))
  })

  it('**打包模式也要写**，值为显式的空数组', async () => {
    getReLaunchEntryArgs.mockReturnValue([])

    await launchDaemon()

    // 不能省略：守护进程要靠「写了空数组」与「压根没写」区分
    // 「打包模式本就不需要」和「派生链路没装配好」
    expect(spawnedEnv()[UI_ENTRY_ARGS_ENV_KEY]).toBe('[]')
  })

  it('守护进程自身的 argv 仍按原样带上入口参数与 --mode', async () => {
    getReLaunchEntryArgs.mockReturnValue(['/abs/app/root'])

    await launchDaemon()

    expect(spawn.mock.calls[0][1]).toEqual(['/abs/app/root', '--mode=launchDaemon'])
  })
})
