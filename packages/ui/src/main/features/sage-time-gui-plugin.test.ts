import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  sendToDaemon: vi.fn(),
  getSageTimeState: vi.fn(),
  restoreSageTimeState: vi.fn()
}))

vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({
  sendToDaemon: mocks.sendToDaemon
}))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/sage-time.mjs', () => ({
  getSageTimeState: mocks.getSageTimeState,
  restoreSageTimeState: mocks.restoreSageTimeState
}))

import SageTimeGuiPlugin from './sage-time-gui-plugin'

const WORKER_ID = 'geekAutoStartWithBossMain'
let savedWorkerId: string | undefined

type TapFn = (...args: any[]) => unknown

/** 用最小的 tap 替身收集插件注册的回调，避免为一条同步逻辑引入 tapable */
function makeHooks() {
  const taps: Record<string, TapFn> = {}
  const hook = (name: string) => ({
    tap: (_tapName: string, fn: TapFn) => {
      taps[name] = fn
    }
  })
  const hooks = {
    sageTimeProgress: hook('progress'),
    sageTimeEnter: hook('enter'),
    sageTimeExit: hook('exit'),
    sageTimeSkipCheck: hook('skip')
  }
  return { hooks, taps }
}

function baseState(extra: Record<string, unknown> = {}) {
  return {
    enabled: true,
    opTimes: 100,
    pauseMinute: 15,
    recordedOpCount: 0,
    totalEnabledTimes: 0,
    phase: 'counting',
    sageTimeEndAt: null,
    ...extra
  }
}

/** apply 期间发出的最后一条消息（restore 测试里就是「恢复后宣告」的那条） */
const sentState = () => mocks.sendToDaemon.mock.calls.at(-1)?.[0]

beforeEach(() => {
  savedWorkerId = process.env.GEEKGEEKRUND_WORKER_ID
  process.env.GEEKGEEKRUND_WORKER_ID = WORKER_ID
  mocks.sendToDaemon.mockReset()
  mocks.getSageTimeState.mockReset().mockImplementation((extra = {}) => baseState(extra))
  mocks.restoreSageTimeState.mockReset().mockReturnValue(null)
})

afterEach(() => {
  if (savedWorkerId === undefined) delete process.env.GEEKGEEKRUND_WORKER_ID
  else process.env.GEEKGEEKRUND_WORKER_ID = savedWorkerId
})

describe('SageTimeGuiPlugin', () => {
  it('全新运行：启动即推一次计数状态；未启用时一条也不推', async () => {
    const { hooks } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)

    // 第一次是向 daemon 询问是否有上一份运行态
    expect(mocks.sendToDaemon).toHaveBeenCalledWith(
      { type: 'get-sage-time-state', workerId: WORKER_ID },
      { needCallback: true, timeout: 5000 }
    )
    expect(sentState()).toMatchObject({
      type: 'worker-to-gui-message',
      workerId: WORKER_ID,
      data: {
        type: 'sage-time-state',
        state: { enabled: true, phase: 'counting', recordedOpCount: 0 }
      }
    })

    mocks.sendToDaemon.mockReset()
    mocks.getSageTimeState.mockReturnValue(baseState({ enabled: false }))
    const disabled = makeHooks()
    await new SageTimeGuiPlugin().apply(disabled.hooks)
    expect(mocks.sendToDaemon).not.toHaveBeenCalled()
  })

  it('自动重启：取回 daemon 里的计数并宣告出去', async () => {
    mocks.sendToDaemon.mockResolvedValueOnce({
      state: { phase: 'counting', recordedOpCount: 42, totalEnabledTimes: 1 }
    })
    mocks.restoreSageTimeState.mockReturnValue({ phase: 'counting', sageTimeEndAt: null })
    mocks.getSageTimeState.mockImplementation((extra = {}) =>
      baseState({ recordedOpCount: 42, totalEnabledTimes: 1, ...extra })
    )

    const { hooks } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)

    expect(mocks.restoreSageTimeState).toHaveBeenCalledWith({
      phase: 'counting',
      recordedOpCount: 42,
      totalEnabledTimes: 1
    })
    expect(sentState()).toMatchObject({
      data: {
        type: 'sage-time-state',
        state: { phase: 'counting', recordedOpCount: 42, totalEnabledTimes: 1 }
      }
    })
  })

  it('摸鱼中重启：把恢复后的 saging 状态（原结束时间）宣告出去', async () => {
    mocks.sendToDaemon.mockResolvedValueOnce({
      state: { phase: 'saging', sageTimeEndAt: 123_456, recordedOpCount: 101 }
    })
    mocks.restoreSageTimeState.mockReturnValue({
      phase: 'saging',
      sageTimeEndAt: 123_456,
      pauseMs: 900_000
    })
    mocks.getSageTimeState.mockImplementation((extra = {}) =>
      baseState({ recordedOpCount: 101, totalEnabledTimes: 2, ...extra })
    )

    const { hooks } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)

    expect(sentState()).toMatchObject({
      data: {
        type: 'sage-time-state',
        state: {
          phase: 'saging',
          sageTimeEndAt: 123_456,
          pauseMs: 900_000,
          recordedOpCount: 101
        }
      }
    })
  })

  it('取状态失败时仍按全新运行宣告，不阻断任务', async () => {
    mocks.sendToDaemon.mockRejectedValueOnce(new Error('daemon down'))

    const { hooks } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)

    expect(mocks.restoreSageTimeState).toHaveBeenCalledWith(null)
    expect(sentState()).toMatchObject({
      data: { state: { phase: 'counting', recordedOpCount: 0 } }
    })
  })

  it('计数/进入状态原样转发给界面', async () => {
    const { hooks, taps } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)
    mocks.sendToDaemon.mockReset()

    const counting = baseState({ recordedOpCount: 12 })
    taps.progress(counting)
    expect(sentState()).toMatchObject({
      data: { type: 'sage-time-state', state: counting }
    })

    const saging = baseState({ phase: 'saging', sageTimeEndAt: 123, pauseMs: 900_000 })
    taps.enter(saging)
    expect(sentState()).toMatchObject({
      data: { type: 'sage-time-state', state: saging }
    })
  })

  it('退出摸鱼时以清零后的计数呈现（Gtag 拿到的仍是原始次数）', async () => {
    const { hooks, taps } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)
    mocks.sendToDaemon.mockReset()

    taps.exit(baseState({ phase: 'counting', recordedOpCount: 101, skipped: true }))

    expect(sentState()).toMatchObject({
      data: {
        type: 'sage-time-state',
        state: { phase: 'counting', recordedOpCount: 0, sageTimeEndAt: null, skipped: true }
      }
    })
  })

  it('按 worker 询问「是否立即结束」', async () => {
    const { hooks, taps } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)
    mocks.sendToDaemon.mockReset().mockResolvedValue({ skipRequested: true })

    await expect(taps.skip({})).resolves.toBe(true)
    expect(mocks.sendToDaemon).toHaveBeenCalledWith(
      { type: 'check-sage-time-skip', workerId: WORKER_ID },
      { needCallback: true, timeout: 5000 }
    )
  })

  it('询问失败时返回 false（继续等满本次暂停，不中断任务）', async () => {
    const { hooks, taps } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)
    mocks.sendToDaemon.mockReset().mockRejectedValue(new Error('daemon down'))

    await expect(taps.skip({})).resolves.toBe(false)
  })

  it('不是任务进程（没有 workerId）时什么都不发', async () => {
    delete process.env.GEEKGEEKRUND_WORKER_ID
    const { hooks, taps } = makeHooks()
    await new SageTimeGuiPlugin().apply(hooks)

    taps.progress(baseState())
    expect(mocks.sendToDaemon).not.toHaveBeenCalled()
  })
})
