import { describe, it, expect, vi, afterEach } from 'vitest'
import { waitForPage } from './wait.mjs'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('waitForPage', () => {
  it('轮询到匹配页面时以该页面 resolve', async () => {
    vi.useFakeTimers()
    const pageA = { id: 'a' }
    const pageB = { id: 'b' }
    const browser = { pages: vi.fn().mockResolvedValue([pageA, pageB]) }
    const predicate = vi.fn((p) => p === pageB)

    const promise = waitForPage(browser, predicate)
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toBe(pageB)
  })

  it('第一个轮询周期前不会 resolve', async () => {
    vi.useFakeTimers()
    const pageA = { id: 'a' }
    const browser = { pages: vi.fn().mockResolvedValue([pageA]) }
    const predicate = vi.fn().mockReturnValue(true)

    let settled = false
    const promise = waitForPage(browser, predicate).then((p) => {
      settled = true
      return p
    })

    // 不足一个 polling 周期
    await vi.advanceTimersByTimeAsync(999)
    expect(settled).toBe(false)
    expect(browser.pages).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await promise
    expect(settled).toBe(true)
  })

  it('从后向前遍历：命中多页时以最后一个（最高索引）页面 resolve', async () => {
    vi.useFakeTimers()
    const pageA = { id: 'a' }
    const pageB = { id: 'b' }
    const browser = { pages: vi.fn().mockResolvedValue([pageA, pageB]) }
    const predicate = vi.fn().mockReturnValue(true) // 两页都命中

    const promise = waitForPage(browser, predicate)
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toBe(pageB)
  })

  it('起初无匹配，后续周期出现匹配则 resolve', async () => {
    vi.useFakeTimers()
    const target = { id: 'target' }
    const browser = {
      pages: vi
        .fn()
        .mockResolvedValueOnce([]) // 第 1 个周期：无页面
        .mockResolvedValue([target]) // 之后：出现目标
    }
    const predicate = vi.fn((p) => p === target)

    const promise = waitForPage(browser, predicate)

    await vi.advanceTimersByTimeAsync(1000)
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toBe(target)
    expect(browser.pages).toHaveBeenCalledTimes(2)
  })

  it('超时后以带时长的错误信息 reject', async () => {
    vi.useFakeTimers()
    const browser = { pages: vi.fn().mockResolvedValue([{ id: 'x' }]) }
    const predicate = vi.fn().mockReturnValue(false) // 永不命中

    const promise = waitForPage(browser, predicate, { timeout: 3000, polling: 1000 })
    const assertion = expect(promise).rejects.toThrow('waitForPage timeout after 3000 ms')

    await vi.advanceTimersByTimeAsync(3000)
    await assertion
  })

  it('支持自定义 polling 间隔', async () => {
    vi.useFakeTimers()
    const target = { id: 't' }
    const browser = { pages: vi.fn().mockResolvedValue([target]) }
    const predicate = vi.fn().mockReturnValue(true)

    const promise = waitForPage(browser, predicate, { polling: 500, timeout: 10000 })

    // 500ms 未到不触发
    await vi.advanceTimersByTimeAsync(499)
    expect(browser.pages).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await expect(promise).resolves.toBe(target)
  })

  it('支持异步 predicate', async () => {
    vi.useFakeTimers()
    const target = { id: 'async' }
    const browser = { pages: vi.fn().mockResolvedValue([target]) }
    const predicate = vi.fn(async (p) => p === target)

    const promise = waitForPage(browser, predicate)
    await vi.advanceTimersByTimeAsync(1000)

    await expect(promise).resolves.toBe(target)
  })
})
