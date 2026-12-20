import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const readDaemonEndpoint = vi.hoisted(() => vi.fn())
vi.mock('./daemon-endpoint', () => ({ readDaemonEndpoint }))

import {
  confirmBrowserLaunchRetry,
  requestLlmConfig,
  requestMessageBox
} from './ui-request-client'

/**
 * 「浏览器反复启动失败，还要继续吗？」的征询。
 *
 * 它决定 worker 在退避用尽后是清零重来一轮，还是以 `USER_REFUSED_CONTINUE` 终态退出；
 * 文案里的「多少秒内几次」直接来自退避计数器，按钮 0 的倒计时就是下一次退避的等待。
 *
 * 这组用例钉两件事：**请求体的形状**（守护进程按它派发 UI 子进程）与
 * **退出码到语义的映射**（0 = 继续，其余 = 中止；问不到也按中止处理）。
 */

const fetchMock = vi.fn()

function okResponse(exitCode: number | null) {
  return new Response(JSON.stringify({ ok: true, exitCode, signal: null }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}

function requestBodyOfLastCall() {
  const [, init] = fetchMock.mock.calls.at(-1)!
  return JSON.parse(String((init as RequestInit).body))
}

beforeEach(() => {
  readDaemonEndpoint.mockReturnValue({ endpoint: 'http://127.0.0.1:65535', token: 'tok' })
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('confirmBrowserLaunchRetry', () => {
  it('按「xx 秒内重启了 xx 次」拼文案，并把下一次退避时长交给按钮倒计时', async () => {
    fetchMock.mockResolvedValue(okResponse(0))

    const answer = await confirmBrowserLaunchRetry({
      attempts: 6,
      elapsedMs: 135_400,
      nextDelayMs: 60_000
    })

    expect(answer).toBe('continue')
    const body = requestBodyOfLastCall()
    expect(body.mode).toBe('messageBox')
    expect(body.params).toMatchObject({
      type: 'warning',
      message: '浏览器进程在 135 秒内重启了 6 次，您的浏览器配置可能存在问题；是否继续运行？',
      buttons: ['是的，继续运行', '中止执行'],
      autoSelectMs: 60_000
    })
  })

  it('退出码 0 = 继续（含倒计时自动选择）', async () => {
    fetchMock.mockResolvedValue(okResponse(0))
    await expect(
      confirmBrowserLaunchRetry({ attempts: 6, elapsedMs: 135_000, nextDelayMs: 60_000 })
    ).resolves.toBe('continue')
  })

  it('退出码 1（中止执行）= abort', async () => {
    fetchMock.mockResolvedValue(okResponse(1))
    await expect(
      confirmBrowserLaunchRetry({ attempts: 6, elapsedMs: 135_000, nextDelayMs: 60_000 })
    ).resolves.toBe('abort')
  })

  it('弹窗弹不出来（守护进程不可用）也按中止处理——不能替用户默认同意', async () => {
    fetchMock.mockRejectedValue(new Error('ECONNREFUSED'))
    await expect(
      confirmBrowserLaunchRetry({ attempts: 6, elapsedMs: 135_000, nextDelayMs: 60_000 })
    ).resolves.toBe('abort')
  })

  it('不足 1 秒也显示 1 秒，文案不会出现「0 秒」', async () => {
    fetchMock.mockResolvedValue(okResponse(0))
    await confirmBrowserLaunchRetry({ attempts: 6, elapsedMs: 200, nextDelayMs: 60_000 })
    expect(requestBodyOfLastCall().params.message).toContain('在 1 秒内重启了 6 次')
  })
})

describe('requestMessageBox E2E 自动选择', () => {
  const envKey = 'GEEKGEEKRUN_E2E_MESSAGE_BOX_AUTO_SELECT_MS'
  afterEach(() => {
    delete process.env[envKey]
  })

  it('显式测试环境变量会为未指定倒计时的提示框补上 autoSelectMs', async () => {
    process.env[envKey] = '1500'
    fetchMock.mockResolvedValue(okResponse(0))
    await requestMessageBox({ message: '至少选择一种计薪方式' })
    expect(requestBodyOfLastCall().params).toMatchObject({
      message: '至少选择一种计薪方式',
      autoSelectMs: 1500
    })
  })

  it('调用方自己的 autoSelectMs 优先，不被测试环境变量覆盖', async () => {
    process.env[envKey] = '1500'
    fetchMock.mockResolvedValue(okResponse(0))
    await requestMessageBox({ message: 'x', autoSelectMs: 60_000 })
    expect(requestBodyOfLastCall().params.autoSelectMs).toBe(60_000)
  })
})

describe('requestLlmConfig', () => {
  it('通过守护进程拉起 llmConfig 独立界面', async () => {
    fetchMock.mockResolvedValue(okResponse(0))
    const result = await requestLlmConfig()
    expect(result.exitCode).toBe(0)
    const body = requestBodyOfLastCall()
    expect(body.mode).toBe('llmConfig')
    expect(body.params).toEqual({})
  })
})
