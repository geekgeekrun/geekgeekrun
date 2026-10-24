import { describe, it, expect, vi } from 'vitest'
import {
  BROWSER_LAUNCH_RETRY_DEFAULTS,
  BROWSER_LAUNCH_RETRY_BASE_ENV,
  BrowserLaunchAbortedError,
  BrowserLaunchFailedError,
  createBrowserLaunchBackoff,
  launchWithBackoff,
  resolveBrowserLaunchRetryOptions
} from './browser-launch-backoff.mjs'

/**
 * 浏览器启动失败的重试退避。
 *
 * 这些用例钉的是**形状**：递增、封顶、成功复位、耗尽即停。它们在缺陷存在时会红——
 * 旧实现的等待是一个固定 5 秒、没有上限，`createBrowserLaunchBackoff` 这个模块根本不存在。
 */

describe('退避序列', () => {
  it('默认 6 次尝试：5 / 10 / 20 / 40 / 60 秒，第 6 次失败后耗尽', () => {
    const backoff = createBrowserLaunchBackoff()
    const delays = []
    for (let i = 0; i < BROWSER_LAUNCH_RETRY_DEFAULTS.maxAttempts - 1; i++) {
      backoff.recordFailure()
      delays.push(backoff.nextDelayMs)
    }
    // 第 5 次等待已经封顶在 60s（40 * 2 = 80 → 60），不出现 80
    expect(delays).toEqual([5000, 10_000, 20_000, 40_000, 60_000])
    expect(backoff.attempts).toBe(5)
    expect(backoff.exhausted).toBe(false)

    // 第 6 次失败：不再产生等待，直接耗尽
    backoff.recordFailure()
    expect(backoff.exhausted).toBe(true)
  })

  it('第一次等待等于原来的固定间隔——改动前的行为是它的特例', () => {
    const backoff = createBrowserLaunchBackoff()
    backoff.recordFailure()
    expect(backoff.nextDelayMs).toBe(5000)
  })

  it('封顶生效：把 base 调大也不会无限增长', () => {
    const backoff = createBrowserLaunchBackoff({ baseMs: 1000, maxDelayMs: 4000, maxAttempts: 10 })
    const delays = []
    for (let i = 0; i < 6; i++) {
      backoff.recordFailure()
      delays.push(backoff.nextDelayMs)
    }
    expect(delays).toEqual([1000, 2000, 4000, 4000, 4000, 4000])
  })

  it('reset 之后重新从 base 开始——退避衡量的是「连续」失败', () => {
    const backoff = createBrowserLaunchBackoff()
    backoff.recordFailure()
    backoff.recordFailure()
    expect(backoff.attempts).toBe(2)

    backoff.reset()
    expect(backoff.attempts).toBe(0)
    expect(backoff.exhausted).toBe(false)
    backoff.recordFailure()
    expect(backoff.nextDelayMs).toBe(5000)
  })
})

describe('基准间隔的环境变量覆盖', () => {
  it('默认取 5000', () => {
    expect(resolveBrowserLaunchRetryOptions({}).baseMs).toBe(5000)
  })

  it(`用 ${BROWSER_LAUNCH_RETRY_BASE_ENV} 压短——验收测试才不用等两分多钟`, () => {
    const opts = resolveBrowserLaunchRetryOptions({ [BROWSER_LAUNCH_RETRY_BASE_ENV]: '500' })
    expect(opts.baseMs).toBe(500)
    // 因子与封顶不开放覆盖：测试要验的正是递增与封顶的形状
    expect(opts.factor).toBe(2)
    expect(opts.maxDelayMs).toBe(60_000)
  })

  it('非法值回落默认——拼错一个环境变量不该把重试变成 0 等待', () => {
    for (const raw of ['', 'abc', '0', '-1', 'NaN']) {
      expect(
        resolveBrowserLaunchRetryOptions({ [BROWSER_LAUNCH_RETRY_BASE_ENV]: raw }).baseMs
      ).toBe(5000)
    }
  })
})

describe('launchWithBackoff', () => {
  const makeSleep = () => {
    const waits = []
    const sleep = vi.fn(async (ms) => {
      waits.push(ms)
    })
    return { sleep, waits }
  }

  it('每次失败睡一次，失败之间按序列递增；成功即返回', async () => {
    const { sleep, waits } = makeSleep()
    const launch = vi
      .fn()
      .mockRejectedValueOnce(new Error('第一次'))
      .mockRejectedValueOnce(new Error('第二次'))
      .mockResolvedValue('browser')

    const result = await launchWithBackoff({ launch, backoff: createBrowserLaunchBackoff(), sleep })

    expect(result).toBe('browser')
    expect(waits).toEqual([5000, 10_000])
    expect(launch).toHaveBeenCalledTimes(3)
  })

  it('成功一次就复位：此前的失败不参与下一次的等待', async () => {
    const { sleep, waits } = makeSleep()
    const backoff = createBrowserLaunchBackoff()
    const launch = vi.fn().mockRejectedValueOnce(new Error('一次失败')).mockResolvedValue('browser')

    await launchWithBackoff({ launch, backoff, sleep })
    expect(backoff.attempts).toBe(0)
    expect(waits).toEqual([5000])
  })

  it('连续失败到上限就抛 BrowserLaunchFailedError，带上次数与最后一次错误', async () => {
    const { sleep, waits } = makeSleep()
    const launch = vi.fn().mockRejectedValue(new Error('Failed to launch the browser process!'))
    const backoff = createBrowserLaunchBackoff()

    const error = await launchWithBackoff({ launch, backoff, sleep }).catch((err) => err)

    expect(error).toBeInstanceOf(BrowserLaunchFailedError)
    expect(error.code).toBe('BROWSER_LAUNCH_FAILED')
    // 6 次尝试 = 5 次等待
    expect(launch).toHaveBeenCalledTimes(6)
    expect(waits).toEqual([5000, 10_000, 20_000, 40_000, 60_000])
    expect(error.detail).toEqual({
      attempts: 6,
      maxAttempts: 6,
      lastError: 'Failed to launch the browser process!'
    })
  })

  it('耗尽后用户选「继续」：清零重来一轮，不再额外等待', async () => {
    const { sleep, waits } = makeSleep()
    const launch = vi
      .fn()
      .mockRejectedValueOnce(new Error('1'))
      .mockRejectedValueOnce(new Error('2'))
      .mockRejectedValueOnce(new Error('3'))
      .mockRejectedValueOnce(new Error('4'))
      .mockRejectedValueOnce(new Error('5'))
      .mockRejectedValueOnce(new Error('6'))
      .mockResolvedValue('browser')
    const onExhausted = vi.fn().mockResolvedValue('continue')
    const backoff = createBrowserLaunchBackoff()

    const result = await launchWithBackoff({ launch, backoff, sleep, onExhausted })

    expect(result).toBe('browser')
    // 6 次失败 + 用户继续后的第 7 次
    expect(launch).toHaveBeenCalledTimes(7)
    // 只有前 5 次退避等待；「继续」那一轮由弹窗里的倒计时充当等待，不再 sleep
    expect(waits).toEqual([5000, 10_000, 20_000, 40_000, 60_000])
    expect(onExhausted).toHaveBeenCalledTimes(1)
    expect(onExhausted).toHaveBeenCalledWith(
      expect.objectContaining({
        attempts: 6,
        maxAttempts: 6,
        nextDelayMs: 60_000
      })
    )
  })

  it('耗尽后用户选「中止」：抛 BrowserLaunchAbortedError（USER_REFUSED_CONTINUE）', async () => {
    const { sleep } = makeSleep()
    const launch = vi.fn().mockRejectedValue(new Error('Failed to launch the browser process!'))
    const onExhausted = vi.fn().mockResolvedValue('abort')

    const error = await launchWithBackoff({
      launch,
      backoff: createBrowserLaunchBackoff(),
      sleep,
      onExhausted
    }).catch((err) => err)

    expect(error).toBeInstanceOf(BrowserLaunchAbortedError)
    expect(error.code).toBe('USER_REFUSED_CONTINUE')
    expect(error.detail).toEqual(
      expect.objectContaining({ attempts: 6, maxAttempts: 6 })
    )
    expect(launch).toHaveBeenCalledTimes(6)
  })

  it('征询弹窗本身失败（问不到用户）→ 按 BROWSER_LAUNCH_FAILED 收场，不冒充用户中止', async () => {
    const { sleep } = makeSleep()
    const launch = vi.fn().mockRejectedValue(new Error('boom'))
    const onExhausted = vi.fn().mockRejectedValue(new Error('daemon down'))

    const error = await launchWithBackoff({
      launch,
      backoff: createBrowserLaunchBackoff(),
      sleep,
      onExhausted
    }).catch((err) => err)

    expect(error).toBeInstanceOf(BrowserLaunchFailedError)
    expect(error.code).toBe('BROWSER_LAUNCH_FAILED')
  })

  it('每次失败都回调 onRetry——日志与界面提示靠它', async () => {
    const { sleep } = makeSleep()
    const onRetry = vi.fn()
    await launchWithBackoff({
      launch: vi.fn().mockRejectedValue(new Error('boom')),
      backoff: createBrowserLaunchBackoff({ maxAttempts: 2 }),
      sleep,
      onRetry
    }).catch(() => undefined)

    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, maxAttempts: 2, delayMs: 5000 })
    )
  })
})
