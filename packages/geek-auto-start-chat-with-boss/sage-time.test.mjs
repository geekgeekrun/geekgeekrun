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
