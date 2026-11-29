import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

/**
 * sage-time.mjs 在【模块加载期】读 readConfigFile('boss.json') 并把归一化后的
 * isSageTimeEnabled / sageTimeOpTimes / sageTimePauseMinute 存为模块单例，
 * 同时 totalEnabledTimes / recordedOpCount 也是模块级可变状态。
 * 因此每个用例都：resetModules → doMock 注入不同 boss.json → doMock sleep（避免真实等待）
 *   → 动态 import 拿到全新单例。
 */

async function load(bossConf) {
  vi.resetModules()
  vi.doMock('./runtime-file-utils.mjs', () => ({
    readConfigFile: () => bossConf
  }))
  const sleepMock = vi.fn().mockResolvedValue(undefined)
  vi.doMock('@geekgeekrun/utils/sleep.mjs', () => ({ sleep: sleepMock }))
  const mod = await import('./sage-time.mjs')
  return { mod, sleepMock }
}

const makeHooks = () => ({
  sageTimeEnter: { promise: vi.fn().mockResolvedValue(undefined) },
  sageTimeExit: { promise: vi.fn().mockResolvedValue(undefined) }
})

// 反复调用直到（含）第 n 次
async function callN(fn, n, opts) {
  for (let i = 0; i < n; i++) {
    await fn(opts)
  }
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('归一化：isSageTimeEnabled', () => {
  it('未配置时默认启用（达阈值会触发暂停）', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 2 })
    const hooks = makeHooks()
    // opTimes=2 → recordedOpCount>2 触发；第 4 次调用触发
    await callN(mod.waitForSageTimeOrJustContinue, 4, { hooks })
    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledTimes(1)
    expect(sleepMock).toHaveBeenCalledTimes(1)
  })

  it('显式关闭时始终直接返回，永不触发暂停', async () => {
    const { mod, sleepMock } = await load({ isSageTimeEnabled: false, sageTimeOpTimes: 1 })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 20, { hooks })
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
    expect(sleepMock).not.toHaveBeenCalled()
  })

  it('sageTimePauseMinute === 0 时视为关闭', async () => {
    const { mod, sleepMock } = await load({ sageTimePauseMinute: 0, sageTimeOpTimes: 1 })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 20, { hooks })
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
    expect(sleepMock).not.toHaveBeenCalled()
  })
})

describe('归一化：sageTimeOpTimes', () => {
  it('< 1 回落到 100（第 102 次调用才触发）', async () => {
    const { mod } = await load({ sageTimeOpTimes: 0 })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 101, { hooks })
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
    await mod.waitForSageTimeOrJustContinue({ hooks }) // 第 102 次
    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledTimes(1)
  })

  it('NaN 回落到 100（50 次调用内不触发）', async () => {
    const { mod } = await load({ sageTimeOpTimes: 'abc' })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 50, { hooks })
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
  })

  it('合法值按原值生效（opTimes=3 → 第 5 次调用触发）', async () => {
    const { mod } = await load({ sageTimeOpTimes: 3 })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 4, { hooks })
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
    await mod.waitForSageTimeOrJustContinue({ hooks }) // 第 5 次
    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledTimes(1)
  })
})

describe('归一化：sageTimePauseMinute', () => {
  it('< 0 回落到 15（暂停 15 分钟）', async () => {
    const { mod, sleepMock } = await load({ sageTimePauseMinute: -5, sageTimeOpTimes: 1 })
    await callN(mod.waitForSageTimeOrJustContinue, 3, {})
    expect(sleepMock).toHaveBeenCalledWith(15 * 60 * 1000)
  })

  it('NaN 回落到 15', async () => {
    const { mod, sleepMock } = await load({ sageTimePauseMinute: 'x', sageTimeOpTimes: 1 })
    await callN(mod.waitForSageTimeOrJustContinue, 3, {})
    expect(sleepMock).toHaveBeenCalledWith(15 * 60 * 1000)
  })

  it('合法值按原值生效（2 分钟）', async () => {
    const { mod, sleepMock } = await load({ sageTimePauseMinute: 2, sageTimeOpTimes: 1 })
    await callN(mod.waitForSageTimeOrJustContinue, 3, {})
    expect(sleepMock).toHaveBeenCalledWith(2 * 60 * 1000)
  })
})

describe('waitForSageTimeOrJustContinue 计数与暂停触发', () => {
  it('触发后 recordedOpCount 归零、totalEnabledTimes 递增，enter/exit 各调用一次/次', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 1 })
    const hooks = makeHooks()

    // 第一次触发：第 3 次调用
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })
    // 第二次触发：再 3 次调用（证明触发后计数已归零）
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })

    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledTimes(2)
    expect(hooks.sageTimeExit.promise).toHaveBeenCalledTimes(2)
    expect(sleepMock).toHaveBeenCalledTimes(2)

    const enterCalls = hooks.sageTimeEnter.promise.mock.calls
    expect(enterCalls[0][0].totalEnabledTimes).toBe(1)
    expect(enterCalls[1][0].totalEnabledTimes).toBe(2)
    // 两次触发时 recordedOpCount 相同 → 说明触发后已归零重新计数
    expect(enterCalls[0][0].recordedOpCount).toBe(2)
    expect(enterCalls[1][0].recordedOpCount).toBe(2)
  })

  it('不传 hooks 也能正常触发暂停而不抛错', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 1 })
    await expect(callN(mod.waitForSageTimeOrJustContinue, 3)).resolves.toBeUndefined()
    expect(sleepMock).toHaveBeenCalledTimes(1)
  })

  it('传入 tag 时不影响触发', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 1 })
    const hooks = makeHooks()
    await callN(mod.waitForSageTimeOrJustContinue, 3, { tag: 'unit', hooks })
    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledWith(
      expect.objectContaining({ tag: 'unit' })
    )
    expect(sleepMock).toHaveBeenCalledTimes(1)
  })
})

describe('摸鱼模式进度与立即结束', () => {
  const withProgress = () => ({
    ...makeHooks(),
    sageTimeProgress: { promise: vi.fn().mockResolvedValue(undefined) }
  })

  it('每次计数都触发进度事件，带上当前次数与阈值', async () => {
    const { mod } = await load({ sageTimeOpTimes: 5 })
    const hooks = withProgress()
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })

    expect(hooks.sageTimeProgress.promise).toHaveBeenCalledTimes(3)
    expect(hooks.sageTimeProgress.promise.mock.calls.at(-1)[0]).toMatchObject({
      enabled: true,
      opTimes: 5,
      recordedOpCount: 3,
      phase: 'counting'
    })
  })

  it('进入摸鱼时带绝对结束时间与暂停时长；退出后进度回到 0', async () => {
    const { mod } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 1 })
    const hooks = withProgress()
    const before = Date.now()
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })

    expect(hooks.sageTimeEnter.promise).toHaveBeenCalledTimes(1)
    const enter = hooks.sageTimeEnter.promise.mock.calls[0][0]
    expect(enter).toMatchObject({ phase: 'saging', pauseMs: 60_000 })
    expect(enter.sageTimeEndAt).toBeGreaterThanOrEqual(before + 60_000)

    const exit = hooks.sageTimeExit.promise.mock.calls[0][0]
    expect(exit).toMatchObject({ phase: 'counting', skipped: false })
    expect(hooks.sageTimeProgress.promise.mock.calls.at(-1)[0].recordedOpCount).toBe(0)
  })

  it('「立即结束」返回 true 时只睡一个轮询间隔就提前退出', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 5 })
    const hooks = {
      ...withProgress(),
      sageTimeSkipCheck: { promise: vi.fn().mockResolvedValue(true) }
    }
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })

    expect(hooks.sageTimeSkipCheck.promise).toHaveBeenCalledTimes(1)
    expect(sleepMock).toHaveBeenCalledTimes(1)
    expect(sleepMock).toHaveBeenCalledWith(1000)
    expect(hooks.sageTimeExit.promise.mock.calls[0][0]).toMatchObject({ skipped: true })
  })

  it('探测「立即结束」抛错时继续等满暂停，不中断任务', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 1 })
    const hooks = {
      ...withProgress(),
      sageTimeSkipCheck: { promise: vi.fn().mockRejectedValue(new Error('daemon down')) }
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await callN(mod.waitForSageTimeOrJustContinue, 3, { hooks })

    // 60s / 1s = 60 次轮询
    expect(hooks.sageTimeSkipCheck.promise).toHaveBeenCalledTimes(60)
    expect(sleepMock).toHaveBeenCalledTimes(60)
    expect(hooks.sageTimeExit.promise.mock.calls[0][0]).toMatchObject({ skipped: false })
  })

  it('未启用时既不推进度也不推进入事件', async () => {
    const { mod } = await load({ isSageTimeEnabled: false })
    const hooks = withProgress()
    await callN(mod.waitForSageTimeOrJustContinue, 10, { hooks })
    expect(hooks.sageTimeProgress.promise).not.toHaveBeenCalled()
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
  })
})

describe('重启后恢复摸鱼状态', () => {
  const withProgress = () => ({
    ...makeHooks(),
    sageTimeProgress: { promise: vi.fn().mockResolvedValue(undefined) }
  })

  it('恢复计数与累计次数：后续进度从恢复值继续', async () => {
    const { mod } = await load({ sageTimeOpTimes: 10 })
    const hooks = withProgress()

    expect(
      mod.restoreSageTimeState({
        phase: 'counting',
        recordedOpCount: 4,
        totalEnabledTimes: 2
      })
    ).toMatchObject({ phase: 'counting' })

    await mod.waitForSageTimeOrJustContinue({ hooks })
    expect(hooks.sageTimeProgress.promise.mock.calls.at(-1)[0]).toMatchObject({
      recordedOpCount: 5,
      totalEnabledTimes: 2
    })
  })

  it('摸鱼中重启：下一个计数点等完剩余时间再收尾，不重开一整段', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 5 })
    // 生产链路里插件始终会挂 skipCheck；带上它才会按 1s 轮询切分等待
    const hooks = {
      ...withProgress(),
      sageTimeSkipCheck: { promise: vi.fn().mockResolvedValue(false) }
    }
    const endAt = Date.now() + 3_000

    expect(
      mod.restoreSageTimeState({
        phase: 'saging',
        sageTimeEndAt: endAt,
        recordedOpCount: 101,
        totalEnabledTimes: 1,
        pauseMs: 300_000
      })
    ).toMatchObject({ phase: 'saging', sageTimeEndAt: endAt, pauseMs: 300_000 })

    await mod.waitForSageTimeOrJustContinue({ hooks })

    // 剩余约 3s → 3 次 1s 轮询，而不是重新等 5 分钟
    expect(sleepMock).toHaveBeenCalledTimes(3)
    expect(hooks.sageTimeExit.promise).toHaveBeenCalledTimes(1)
    expect(hooks.sageTimeExit.promise.mock.calls[0][0]).toMatchObject({
      phase: 'counting',
      skipped: false
    })
    expect(hooks.sageTimeProgress.promise.mock.calls.at(-1)[0].recordedOpCount).toBe(0)
    // 续接不重发 enter、也不额外计数
    expect(hooks.sageTimeEnter.promise).not.toHaveBeenCalled()
  })

  it('停机期间摸鱼已结束：恢复为计数状态、计数清零、保留累计次数', async () => {
    const { mod } = await load({ sageTimeOpTimes: 10 })

    expect(
      mod.restoreSageTimeState({
        phase: 'saging',
        sageTimeEndAt: Date.now() - 1_000,
        recordedOpCount: 101,
        totalEnabledTimes: 3
      })
    ).toEqual({ phase: 'counting', sageTimeEndAt: null })

    const hooks = withProgress()
    await mod.waitForSageTimeOrJustContinue({ hooks })
    expect(hooks.sageTimeProgress.promise.mock.calls.at(-1)[0]).toMatchObject({
      recordedOpCount: 1,
      totalEnabledTimes: 3
    })
  })

  it('未启用 / 无快照时不恢复', async () => {
    const disabled = await load({ isSageTimeEnabled: false })
    expect(disabled.mod.restoreSageTimeState({ phase: 'counting', recordedOpCount: 5 })).toBeNull()

    const enabled = await load({ sageTimeOpTimes: 10 })
    expect(enabled.mod.restoreSageTimeState(null)).toBeNull()
    expect(
      enabled.mod.restoreSageTimeState({ phase: 'counting', recordedOpCount: -1 })
    ).toMatchObject({ phase: 'counting' })
  })

  it('续接摸鱼期间也支持「立即结束」', async () => {
    const { mod, sleepMock } = await load({ sageTimeOpTimes: 1, sageTimePauseMinute: 5 })
    const hooks = {
      ...withProgress(),
      sageTimeSkipCheck: { promise: vi.fn().mockResolvedValue(true) }
    }

    mod.restoreSageTimeState({ phase: 'saging', sageTimeEndAt: Date.now() + 60_000 })
    await mod.waitForSageTimeOrJustContinue({ hooks })

    expect(hooks.sageTimeSkipCheck.promise).toHaveBeenCalledTimes(1)
    expect(sleepMock).toHaveBeenCalledTimes(1)
    expect(hooks.sageTimeExit.promise.mock.calls[0][0].skipped).toBe(true)
  })
})
