import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { blockNavigation } from './block-navigation.mjs'

// ---- 替身工厂 ----
// 造一个假的 puppeteer page，捕获注册的 'request' handler，便于逐个投喂假 request。
function createFakePage() {
  const mainFrame = { name: 'main' }
  const handlers = { request: [] }
  const page = {
    _mainFrame: mainFrame,
    url: vi.fn().mockReturnValue('https://example.com/'),
    setRequestInterception: vi.fn().mockResolvedValue(undefined),
    mainFrame: vi.fn().mockReturnValue(mainFrame),
    on: vi.fn((event, fn) => {
      ;(handlers[event] ||= []).push(fn)
    }),
    off: vi.fn(),
    // 便于测试直接触发 handler
    _emit(event, ...args) {
      for (const fn of handlers[event] || []) fn(...args)
    },
    _handlers: handlers
  }
  return { page, mainFrame }
}

// 造一个假的 request 替身。
function createFakeRequest({ isNavigation = true, frame, continueThrows = false } = {}) {
  const req = {
    isNavigationRequest: vi.fn().mockReturnValue(isNavigation),
    frame: vi.fn().mockReturnValue(frame),
    abort: vi.fn().mockResolvedValue(undefined),
    continue: vi.fn(() => {
      if (continueThrows) throw new Error('cannot continue')
    })
  }
  return req
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('blockNavigation - 初始化', () => {
  it('开启请求拦截并注册 request 监听器', async () => {
    const { page } = createFakePage()
    await blockNavigation(page)

    expect(page.setRequestInterception).toHaveBeenCalledWith(true)
    expect(page.on).toHaveBeenCalledWith('request', expect.any(Function))
    expect(console.log).toHaveBeenCalled()
  })

  it('返回带 dispose 方法的对象', async () => {
    const { page } = createFakePage()
    const ret = await blockNavigation(page)
    expect(typeof ret.dispose).toBe('function')
  })
})

describe('blockNavigation - handler 决策', () => {
  it('主框架导航请求且 predictor 为真时 abort("aborted")', async () => {
    const { page, mainFrame } = createFakePage()
    const predictor = vi.fn().mockReturnValue(true)
    await blockNavigation(page, predictor)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    page._emit('request', req)

    expect(req.abort).toHaveBeenCalledWith('aborted')
    expect(req.continue).not.toHaveBeenCalled()
    // predictor 应收到 request 对象
    expect(predictor).toHaveBeenCalledWith(req)
  })

  it('主框架导航请求但 predictor 为假时 continue', async () => {
    const { page, mainFrame } = createFakePage()
    const predictor = vi.fn().mockReturnValue(false)
    await blockNavigation(page, predictor)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    page._emit('request', req)

    expect(req.abort).not.toHaveBeenCalled()
    expect(req.continue).toHaveBeenCalledTimes(1)
  })

  it('非主框架的导航请求一律 continue（不 abort）', async () => {
    const { page } = createFakePage()
    const predictor = vi.fn().mockReturnValue(true)
    await blockNavigation(page, predictor)

    const otherFrame = { name: 'iframe' }
    const req = createFakeRequest({ isNavigation: true, frame: otherFrame })
    page._emit('request', req)

    expect(req.abort).not.toHaveBeenCalled()
    expect(req.continue).toHaveBeenCalledTimes(1)
  })

  it('非导航请求（即使在主框架）一律 continue', async () => {
    const { page, mainFrame } = createFakePage()
    const predictor = vi.fn().mockReturnValue(true)
    await blockNavigation(page, predictor)

    const req = createFakeRequest({ isNavigation: false, frame: mainFrame })
    page._emit('request', req)

    expect(req.abort).not.toHaveBeenCalled()
    expect(req.continue).toHaveBeenCalledTimes(1)
  })

  it('默认 predictor 为恒真：主框架导航请求被 abort', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page) // 使用默认 predictor

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    page._emit('request', req)

    expect(req.abort).toHaveBeenCalledWith('aborted')
  })

  it('continue 抛错时被 try/catch 吞掉，不向外抛', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page, () => false)

    const req = createFakeRequest({
      isNavigation: true,
      frame: mainFrame,
      continueThrows: true
    })

    expect(() => page._emit('request', req)).not.toThrow()
    expect(req.continue).toHaveBeenCalledTimes(1)
  })
})

describe('blockNavigation - dispose', () => {
  it('dispose 移除同一 handler 并关闭请求拦截', async () => {
    const { page } = createFakePage()
    const ret = await blockNavigation(page)

    const registeredHandler = page._handlers.request[0]
    await ret.dispose()

    expect(page.off).toHaveBeenCalledWith('request', registeredHandler)
    expect(page.setRequestInterception).toHaveBeenLastCalledWith(false)
  })
})
