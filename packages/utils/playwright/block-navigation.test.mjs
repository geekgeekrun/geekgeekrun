import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { blockNavigation } from './block-navigation.mjs'

// ---- 替身工厂 ----
// 造一个假的 Playwright page，捕获注册到 route('**/*', handler) 的 handler，便于逐个投喂假 route/request。
function createFakePage() {
  const mainFrame = { name: 'main' }
  let routeHandler = null
  const page = {
    url: vi.fn().mockReturnValue('https://example.com/'),
    mainFrame: vi.fn().mockReturnValue(mainFrame),
    route: vi.fn(async (_pattern, fn) => {
      routeHandler = fn
    }),
    unroute: vi.fn().mockResolvedValue(undefined),
    // 便于测试直接触发 handler
    _invoke: (route, request) => routeHandler(route, request),
    get _handler() {
      return routeHandler
    }
  }
  return { page, mainFrame }
}

function createFakeRequest({ isNavigation = true, frame } = {}) {
  return {
    isNavigationRequest: vi.fn().mockReturnValue(isNavigation),
    frame: vi.fn().mockReturnValue(frame),
    url: vi.fn().mockReturnValue('https://example.com/x')
  }
}

function createFakeRoute({ req, continueRejects = false } = {}) {
  return {
    abort: vi.fn().mockResolvedValue(undefined),
    continue: continueRejects
      ? vi.fn().mockRejectedValue(new Error('cannot continue'))
      : vi.fn().mockResolvedValue(undefined),
    request: vi.fn().mockReturnValue(req)
  }
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('blockNavigation(playwright) - 初始化', () => {
  it('注册 route("**/*", handler)', async () => {
    const { page } = createFakePage()
    await blockNavigation(page)
    expect(page.route).toHaveBeenCalledWith('**/*', expect.any(Function))
    expect(console.log).toHaveBeenCalled()
  })

  it('返回带 dispose 方法的对象', async () => {
    const { page } = createFakePage()
    const ret = await blockNavigation(page)
    expect(typeof ret.dispose).toBe('function')
  })
})

describe('blockNavigation(playwright) - handler 决策', () => {
  it('主框架导航请求且 predictor 为真时 abort("aborted")', async () => {
    const { page, mainFrame } = createFakePage()
    const predictor = vi.fn().mockReturnValue(true)
    await blockNavigation(page, predictor)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    const route = createFakeRoute({ req })
    await page._invoke(route, req)

    expect(route.abort).toHaveBeenCalledWith('aborted')
    expect(route.continue).not.toHaveBeenCalled()
    expect(predictor).toHaveBeenCalledWith(req)
  })

  it('主框架导航请求但 predictor 为假时 continue', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page, () => false)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    const route = createFakeRoute({ req })
    await page._invoke(route, req)

    expect(route.abort).not.toHaveBeenCalled()
    expect(route.continue).toHaveBeenCalledTimes(1)
  })

  it('非主框架的导航请求一律 continue（不 abort）', async () => {
    const { page } = createFakePage()
    await blockNavigation(page, () => true)

    const req = createFakeRequest({ isNavigation: true, frame: { name: 'iframe' } })
    const route = createFakeRoute({ req })
    await page._invoke(route, req)

    expect(route.abort).not.toHaveBeenCalled()
    expect(route.continue).toHaveBeenCalledTimes(1)
  })

  it('非导航请求（即使在主框架）一律 continue', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page, () => true)

    const req = createFakeRequest({ isNavigation: false, frame: mainFrame })
    const route = createFakeRoute({ req })
    await page._invoke(route, req)

    expect(route.abort).not.toHaveBeenCalled()
    expect(route.continue).toHaveBeenCalledTimes(1)
  })

  it('默认 predictor 为恒真：主框架导航请求被 abort', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    const route = createFakeRoute({ req })
    await page._invoke(route, req)

    expect(route.abort).toHaveBeenCalledWith('aborted')
  })

  it('request 未随 handler 传入时回退到 route.request()', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    const route = createFakeRoute({ req })
    await page._invoke(route, undefined) // 仅传 route

    expect(route.request).toHaveBeenCalled()
    expect(route.abort).toHaveBeenCalledWith('aborted')
  })

  it('continue 抛错时被 try/catch 吞掉，不向外抛', async () => {
    const { page, mainFrame } = createFakePage()
    await blockNavigation(page, () => false)

    const req = createFakeRequest({ isNavigation: true, frame: mainFrame })
    const route = createFakeRoute({ req, continueRejects: true })

    await expect(page._invoke(route, req)).resolves.toBeUndefined()
    expect(route.continue).toHaveBeenCalledTimes(1)
  })
})

describe('blockNavigation(playwright) - dispose', () => {
  it('dispose 用同一 handler 调用 unroute', async () => {
    const { page } = createFakePage()
    const ret = await blockNavigation(page)
    const registeredHandler = page._handler
    await ret.dispose()
    expect(page.unroute).toHaveBeenCalledWith('**/*', registeredHandler)
  })
})
