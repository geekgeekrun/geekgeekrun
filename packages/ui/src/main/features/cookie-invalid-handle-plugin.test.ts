import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const sendToDaemon = vi.hoisted(() => vi.fn())
vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({ sendToDaemon }))

const requestCookieAssistant = vi.hoisted(() => vi.fn())
vi.mock('./ui-request-client', () => ({ requestCookieAssistant }))

const checkCookieListFormat = vi.hoisted(() => vi.fn())
vi.mock('../../common/utils/cookie', () => ({ checkCookieListFormat }))

vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({ sleep: vi.fn(() => Promise.resolve()) }))

const readStorageFile = vi.hoisted(() => vi.fn())
const writeStorageFile = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  readStorageFile,
  writeStorageFile
}))

const dockShow = vi.hoisted(() => vi.fn(() => Promise.resolve()))
const dockHide = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('electron', () => ({ app: { dock: { show: dockShow, hide: dockHide } } }))

import { CookieInvalidHandlePlugin } from './cookie-invalid-handle-plugin'

// 采集插件注册到 tapable 风格 hooks 的回调
function collectTaps() {
  const taps: Record<string, (arg?: unknown) => Promise<unknown>> = {}
  const hooks = {
    cookieWillSet: { tapPromise: (_: string, fn: never) => (taps.cookieWillSet = fn) },
    userInfoResponse: { tapPromise: (_: string, fn: never) => (taps.userInfoResponse = fn) }
  }
  new CookieInvalidHandlePlugin().apply(hooks as never)
  return taps
}

beforeEach(() => {
  sendToDaemon.mockReset()
  requestCookieAssistant.mockReset()
  checkCookieListFormat.mockReset()
  readStorageFile.mockReset()
  writeStorageFile.mockReset().mockResolvedValue(undefined)
  dockShow.mockClear()
  dockHide.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('cookieWillSet hook', () => {
  it('cookie 有效时直接上报 basic-cookie-check fulfilled', async () => {
    checkCookieListFormat.mockReturnValue(true)
    const { cookieWillSet } = collectTaps()
    await cookieWillSet({ cookies: [{ name: 'x' }], browser: null })

    expect(requestCookieAssistant).not.toHaveBeenCalled()
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'basic-cookie-check', status: 'fulfilled' }
        })
      })
    )
  })

  it('cookie 无效 → 关闭浏览器、登录、以新 cookie 原地替换后上报 fulfilled', async () => {
    // 首次校验入参 cookies 为 false，登录后校验 newCookies 为 true
    checkCookieListFormat.mockReturnValueOnce(false).mockReturnValueOnce(true)
    const newCookies = [{ name: 'fresh' }]
    readStorageFile.mockReturnValue(newCookies)
    requestCookieAssistant.mockResolvedValue({ exitCode: 0 })
    const close = vi.fn(() => Promise.resolve())
    const cookies: unknown[] = [{ name: 'stale' }]

    const { cookieWillSet } = collectTaps()
    await cookieWillSet({ cookies, browser: { close } })

    expect(close).toHaveBeenCalledTimes(1)
    expect(requestCookieAssistant).toHaveBeenCalled()
    // worker 自己没有窗口，**不碰 Dock**：登录助手是守护进程另起的独立界面进程，自带图标。
    // （此前这里断言的是 worker 会 show / hide Dock——助手还在 worker 进程内建窗时代的遗留。）
    expect(dockShow).not.toHaveBeenCalled()
    expect(dockHide).not.toHaveBeenCalled()
    // 原地替换：同一数组引用，内容变为 newCookies
    expect(cookies).toEqual(newCookies)
    expect(sendToDaemon).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'basic-cookie-check', status: 'fulfilled' }
        })
      })
    )
  })

  it('用户取消登录 → 上报 rejected 并抛 LOGIN_STATUS_INVALID', async () => {
    checkCookieListFormat.mockReturnValue(false)
    // exitCode=1 表示用户取消，源码内部会抛 USER_CANCELLED_LOGIN
    requestCookieAssistant.mockResolvedValue({ exitCode: 1 })

    const { cookieWillSet } = collectTaps()
    await expect(cookieWillSet({ cookies: [], browser: null })).rejects.toThrow(
      'LOGIN_STATUS_INVALID'
    )
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'basic-cookie-check', status: 'rejected' }
        })
      })
    )
  })

  it('登录助手超时 → 与用户取消同路：上报 rejected 并抛 LOGIN_STATUS_INVALID，不再重开弹窗', async () => {
    checkCookieListFormat.mockReturnValue(false)
    // 无人值守：窗口被守护进程按超时关闭，而不是用户点了取消
    requestCookieAssistant.mockResolvedValue({ exitCode: null, signal: 'SIGTERM', timedOut: true })

    const { cookieWillSet } = collectTaps()
    await expect(cookieWillSet({ cookies: [], browser: null })).rejects.toThrow(
      'LOGIN_STATUS_INVALID'
    )
    // 不能落进「sleep 后重读 → 仍不合法 → 再弹一次」的循环
    expect(requestCookieAssistant).toHaveBeenCalledTimes(1)
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'basic-cookie-check', status: 'rejected' }
        })
      })
    )
  })

  it('登录助手必须带 10 分钟等待上限', async () => {
    checkCookieListFormat.mockReturnValueOnce(false).mockReturnValueOnce(true)
    readStorageFile.mockReturnValue([{ name: 'fresh' }])
    requestCookieAssistant.mockResolvedValue({ exitCode: 0 })

    const { cookieWillSet } = collectTaps()
    await cookieWillSet({ cookies: [], browser: null })

    expect(requestCookieAssistant).toHaveBeenCalledWith(undefined, 10 * 60 * 1000)
  })
})

describe('userInfoResponse hook', () => {
  it('模拟运行：跳过两项登录检查，但都上报 skipped 供运行面板展示', async () => {
    vi.stubEnv('GEEKGEEKRUN_SKIP_LOGIN_CHECK', '1')

    const { cookieWillSet, userInfoResponse } = collectTaps()
    await cookieWillSet({ cookies: [], browser: null })
    await expect(
      userInfoResponse({ userInfoResponse: { code: 1 }, browser: null })
    ).resolves.toBeUndefined()

    expect(checkCookieListFormat).not.toHaveBeenCalled()
    expect(requestCookieAssistant).not.toHaveBeenCalled()
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'basic-cookie-check', status: 'skipped' }
        })
      })
    )
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'login-status-check', status: 'skipped' }
        })
      })
    )
  })

  it('code === 0 → 上报 login-status-check fulfilled 且不关闭浏览器', async () => {
    const close = vi.fn(() => Promise.resolve())
    const { userInfoResponse } = collectTaps()
    await expect(
      userInfoResponse({ userInfoResponse: { code: 0 }, browser: { close } })
    ).resolves.toBeUndefined()

    expect(close).not.toHaveBeenCalled()
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'login-status-check', status: 'fulfilled' }
        })
      })
    )
  })

  it('code !== 0 且登录成功 → 清空 cookie、重登，最后以 THROW_FOR_RETRY 拒绝重试', async () => {
    requestCookieAssistant.mockResolvedValue({ exitCode: 0 })
    const close = vi.fn(() => Promise.resolve())
    const { userInfoResponse } = collectTaps()

    await expect(
      userInfoResponse({ userInfoResponse: { code: 1 }, browser: { close } })
    ).rejects.toThrow('THROW_FOR_RETRY')

    expect(close).toHaveBeenCalled()
    expect(writeStorageFile).toHaveBeenCalledWith('boss-cookies.json', [])
    expect(requestCookieAssistant).toHaveBeenCalled()
  })

  it('code !== 0 且用户取消登录 → 上报 rejected 并抛 LOGIN_STATUS_INVALID', async () => {
    requestCookieAssistant.mockResolvedValue({ exitCode: 1 })
    const { userInfoResponse } = collectTaps()

    await expect(
      userInfoResponse({ userInfoResponse: { code: 1 }, browser: null })
    ).rejects.toThrow('LOGIN_STATUS_INVALID')

    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'login-status-check', status: 'rejected' }
        })
      })
    )
  })

  it('code !== 0 且登录助手超时 → 同样按登录失效收场', async () => {
    requestCookieAssistant.mockResolvedValue({ exitCode: null, signal: 'SIGTERM', timedOut: true })
    const { userInfoResponse } = collectTaps()

    await expect(
      userInfoResponse({ userInfoResponse: { code: 1 }, browser: null })
    ).rejects.toThrow('LOGIN_STATUS_INVALID')

    expect(requestCookieAssistant).toHaveBeenCalledWith(undefined, 10 * 60 * 1000)
    expect(sendToDaemon).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          step: { id: 'login-status-check', status: 'rejected' }
        })
      })
    )
  })
})
