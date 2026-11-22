import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DOWNLOAD_FAILED_REASON,
  buildDownloadErrorMessage,
  createProgressWatchdog,
  isDownloadSuccess,
  resolveDownloadFailure
} from './protocol'

afterEach(() => {
  vi.useRealTimers()
})

describe('buildDownloadErrorMessage', () => {
  it('Error → 带原因码、名称、消息与栈', () => {
    const err = new Error('download exploded')
    const message = buildDownloadErrorMessage(err)
    expect(message).toMatchObject({
      type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
      reason: DOWNLOAD_FAILED_REASON,
      name: 'Error',
      message: 'download exploded'
    })
    expect(message.stack).toContain('download exploded')
  })

  it('非 Error → 转字符串消息，仍带原因码', () => {
    expect(buildDownloadErrorMessage('boom')).toEqual({
      type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
      reason: DOWNLOAD_FAILED_REASON,
      message: 'boom'
    })
  })
})

describe('resolveDownloadFailure', () => {
  it('优先使用子进程回传的 reason/message', () => {
    expect(
      resolveDownloadFailure({ reason: 'CUSTOM', message: 'nope', extra: 1 })
    ).toEqual({
      code: 'CUSTOM',
      message: 'nope',
      detail: { reason: 'CUSTOM', message: 'nope', extra: 1 }
    })
  })

  it('没收到子进程消息时回退为 DEPENDENCY_DOWNLOAD_FAILED，不误判成功', () => {
    expect(resolveDownloadFailure(null)).toEqual({
      code: DOWNLOAD_FAILED_REASON,
      message: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
      detail: null
    })
  })
})

describe('isDownloadSuccess', () => {
  it('退出码 0 且文件存在才算成功', () => {
    expect(isDownloadSuccess(0, 'chrome.exe', () => true)).toBe(true)
    expect(isDownloadSuccess(0, 'chrome.exe', () => false)).toBe(false)
    expect(isDownloadSuccess(1, 'chrome.exe', () => true)).toBe(false)
    expect(isDownloadSuccess(null, 'chrome.exe', () => true)).toBe(false)
  })
})

describe('createProgressWatchdog', () => {
  it('进度停滞超过 10 秒触发超时', () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const watchdog = createProgressWatchdog({ onTimeout })

    watchdog.onProgress(1, 100)
    vi.advanceTimersByTime(9_999)
    expect(onTimeout).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onTimeout).toHaveBeenCalledOnce()
  })

  it('持续有进度会重置计时', () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const watchdog = createProgressWatchdog({ onTimeout })

    watchdog.onProgress(1, 100)
    vi.advanceTimersByTime(9_000)
    watchdog.onProgress(2, 100)
    vi.advanceTimersByTime(9_000)
    expect(onTimeout).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(onTimeout).toHaveBeenCalledOnce()
  })

  it('进度到达 total 后不再计时，dispose 可取消', () => {
    vi.useFakeTimers()
    const onTimeout = vi.fn()
    const watchdog = createProgressWatchdog({ onTimeout })

    watchdog.onProgress(1, 100)
    watchdog.onProgress(100, 100)
    vi.advanceTimersByTime(20_000)
    expect(onTimeout).not.toHaveBeenCalled()

    watchdog.onProgress(100, 200)
    watchdog.dispose()
    vi.advanceTimersByTime(20_000)
    expect(onTimeout).not.toHaveBeenCalled()
  })
})
