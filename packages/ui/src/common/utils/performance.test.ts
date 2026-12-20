import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { measureExecutionTime } from './performance'

describe('common/utils/performance measureExecutionTime', () => {
  let logSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    logSpy.mockRestore()
  })

  it('传入 Promise：等待其完成并返回该 Promise', async () => {
    const promise = Promise.resolve('resolved-value')
    const result = await measureExecutionTime(promise)
    expect(result).toBe('resolved-value')
    expect(logSpy).toHaveBeenCalledTimes(1)
    expect(String(logSpy.mock.calls[0][0])).toMatch(/execution duration \d+ms/)
  })

  it('传入同步函数：调用并返回其返回值', async () => {
    const fn = vi.fn(() => 42)
    const result = await measureExecutionTime(fn)
    expect(result).toBe(42)
    expect(fn).toHaveBeenCalledTimes(1)
    expect(logSpy).toHaveBeenCalledTimes(1)
  })

  it('传入异步函数：await 其返回并解包结果', async () => {
    const fn = vi.fn(async () => {
      return 'async-result'
    })
    const result = await measureExecutionTime(fn)
    expect(result).toBe('async-result')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(logSpy).toHaveBeenCalledTimes(1)
  })

  it('日志内容形如 execution duration <ms>ms', async () => {
    await measureExecutionTime(() => 'x')
    expect(String(logSpy.mock.calls[0][0])).toMatch(/^execution duration \d+ms$/)
  })
})
