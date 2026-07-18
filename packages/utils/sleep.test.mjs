import { describe, it, expect, vi, afterEach } from 'vitest'
import { sleep, sleepWithRandomDelay } from './sleep.mjs'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('sleep', () => {
  it('返回一个 Promise', () => {
    vi.useFakeTimers()
    const p = sleep(0)
    expect(p).toBeInstanceOf(Promise)
    vi.runAllTimers()
    return p
  })

  it('在指定毫秒后才 resolve', async () => {
    vi.useFakeTimers()
    let resolved = false
    const p = sleep(1000).then(() => {
      resolved = true
    })

    // 尚未推进定时器，不应 resolve
    await Promise.resolve()
    expect(resolved).toBe(false)

    // 推进到临界点前一刻仍未 resolve
    await vi.advanceTimersByTimeAsync(999)
    expect(resolved).toBe(false)

    // 到点后 resolve
    await vi.advanceTimersByTimeAsync(1)
    await p
    expect(resolved).toBe(true)
  })

  it('以 setTimeout 注册且延时等于入参', () => {
    vi.useFakeTimers()
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    sleep(500)
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 500)
  })
})

describe('sleepWithRandomDelay', () => {
  it('延时为 base + Math.random()*1000（random=0 时取下界）', async () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

    let done = false
    const p = sleepWithRandomDelay(200).then(() => {
      done = true
    })

    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 200)
    await vi.advanceTimersByTimeAsync(200)
    await p
    expect(done).toBe(true)
  })

  it('random=0.5 时延时为 base + 500', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

    sleepWithRandomDelay(300)
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 800)
  })

  it('random 接近 1 时延时接近 base + 1000（上界）', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0.999)
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')

    sleepWithRandomDelay(0)
    expect(setTimeoutSpy).toHaveBeenCalledWith(expect.any(Function), 999)
  })

  it('返回一个 Promise', () => {
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const p = sleepWithRandomDelay(0)
    expect(p).toBeInstanceOf(Promise)
    vi.runAllTimers()
    return p
  })
})
