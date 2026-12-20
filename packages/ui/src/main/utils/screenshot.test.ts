import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// —— 替身化与守护进程/worker 的 IPC 依赖，绝不建立真实连接 ——
const sendToDaemonMock = vi.hoisted(() => vi.fn())
const checkShouldExitMock = vi.hoisted(() => vi.fn())

vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({
  sendToDaemon: sendToDaemonMock
}))
vi.mock('./worker', () => ({
  checkShouldExit: checkShouldExitMock
}))

import {
  SCREENSHOT_INTERVAL_MS,
  pushCurrentPageScreenshot,
  PeriodPushCurrentPageScreenshotPlugin
} from './screenshot'

beforeEach(() => {
  sendToDaemonMock.mockReset().mockResolvedValue(undefined)
  checkShouldExitMock.mockReset().mockResolvedValue(false)
  process.env.GEEKGEEKRUND_WORKER_ID = 'worker-42'
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('SCREENSHOT_INTERVAL_MS', () => {
  it('截图间隔为 2500ms', () => {
    expect(SCREENSHOT_INTERVAL_MS).toBe(2500)
  })
})

describe('pushCurrentPageScreenshot', () => {
  it('page 为空时直接返回，不发送消息', async () => {
    await pushCurrentPageScreenshot(null)
    expect(sendToDaemonMock).not.toHaveBeenCalled()
  })

  it('正常截图并以 data URL 形式推送到守护进程', async () => {
    const page = {
      screenshot: vi.fn().mockResolvedValue('BASE64DATA'),
      url: vi.fn().mockReturnValue('https://example.com/job')
    }
    const before = Date.now()
    await pushCurrentPageScreenshot(page)
    const after = Date.now()

    expect(page.screenshot).toHaveBeenCalledWith({
      type: 'jpeg',
      quality: 60,
      encoding: 'base64',
      fullPage: false
    })
    expect(sendToDaemonMock).toHaveBeenCalledTimes(1)
    const payload = sendToDaemonMock.mock.calls[0][0]
    expect(payload.type).toBe('worker-screenshot')
    expect(payload.workerId).toBe('worker-42')
    expect(payload.data.screenshot).toBe('data:image/jpeg;base64,BASE64DATA')
    expect(payload.data.pageUrl).toBe('https://example.com/job')
    expect(payload.data.screenshotAt).toBeGreaterThanOrEqual(before)
    expect(payload.data.screenshotAt).toBeLessThanOrEqual(after)
  })

  it('page.url 缺失时 pageUrl 为 null', async () => {
    const page = {
      screenshot: vi.fn().mockResolvedValue('X')
      // 无 url 方法
    }
    await pushCurrentPageScreenshot(page as never)
    const payload = sendToDaemonMock.mock.calls[0][0]
    expect(payload.data.pageUrl).toBeNull()
  })

  it('遇到 Session closed 错误时抛出 PAGE_CLOSED', async () => {
    const page = {
      screenshot: vi.fn().mockRejectedValue(new Error('Protocol error: Session closed.'))
    }
    await expect(pushCurrentPageScreenshot(page as never)).rejects.toThrow('PAGE_CLOSED')
    expect(sendToDaemonMock).not.toHaveBeenCalled()
  })

  it('其它截图错误不抛出，仅告警且不推送', async () => {
    const page = {
      screenshot: vi.fn().mockRejectedValue(new Error('some other error'))
    }
    await expect(pushCurrentPageScreenshot(page as never)).resolves.toBeUndefined()
    expect(sendToDaemonMock).not.toHaveBeenCalled()
    expect(console.warn).toHaveBeenCalled()
  })
})

describe('PeriodPushCurrentPageScreenshotPlugin', () => {
  it('apply 以固定插件名向 pageGotten 钩子注册', () => {
    const tap = vi.fn()
    const hooks = { pageGotten: { tap } }
    new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)
    expect(tap).toHaveBeenCalledTimes(1)
    expect(tap.mock.calls[0][0]).toBe('PeriodPushCurrentPageScreenshotPlugin')
    expect(typeof tap.mock.calls[0][1]).toBe('function')
  })

  it('页面已关闭时不检查退出、不截图', async () => {
    let registered: (page: unknown) => void = () => {}
    const hooks = { pageGotten: { tap: (_name: string, fn: typeof registered) => (registered = fn) } }
    new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)

    const page = { isClosed: vi.fn().mockReturnValue(true), screenshot: vi.fn() }
    await registered(page)
    await Promise.resolve()

    expect(checkShouldExitMock).not.toHaveBeenCalled()
    expect(sendToDaemonMock).not.toHaveBeenCalled()
  })

  it('应退出时提前返回，不截图', async () => {
    checkShouldExitMock.mockResolvedValue(true)
    let registered: (page: unknown) => void = () => {}
    const hooks = { pageGotten: { tap: (_name: string, fn: typeof registered) => (registered = fn) } }
    new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)

    const page = { isClosed: vi.fn().mockReturnValue(false), screenshot: vi.fn() }
    await registered(page)
    await Promise.resolve()

    expect(checkShouldExitMock).toHaveBeenCalled()
    expect(page.screenshot).not.toHaveBeenCalled()
    expect(sendToDaemonMock).not.toHaveBeenCalled()
  })

  it('未关闭且无需退出时截图并安排下一次轮询', async () => {
    vi.useFakeTimers()
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    let registered: (page: unknown) => Promise<void> = async () => {}
    const hooks = {
      pageGotten: { tap: (_name: string, fn: typeof registered) => (registered = fn) }
    }
    new PeriodPushCurrentPageScreenshotPlugin().apply(hooks)

    const page = {
      isClosed: vi.fn().mockReturnValue(false),
      screenshot: vi.fn().mockResolvedValue('IMG'),
      url: vi.fn().mockReturnValue('https://x')
    }
    // tap 回调是同步的，仅点火内部 async 轮询而不 await；
    // 故手动冲刷若干微任务，推进 checkShouldExit→screenshot→sendToDaemon 链路。
    registered(page)
    for (let i = 0; i < 10; i++) {
      await Promise.resolve()
    }

    expect(sendToDaemonMock).toHaveBeenCalledTimes(1)
    // 安排下一次轮询：延时应为 SCREENSHOT_INTERVAL_MS
    const scheduled = setTimeoutSpy.mock.calls.some((c) => c[1] === SCREENSHOT_INTERVAL_MS)
    expect(scheduled).toBe(true)

    vi.clearAllTimers()
    vi.useRealTimers()
  })
})
