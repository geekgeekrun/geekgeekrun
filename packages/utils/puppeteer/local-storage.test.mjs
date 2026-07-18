import { describe, it, expect, vi, afterEach } from 'vitest'
import { setDomainLocalStorage } from './local-storage.mjs'

// 造一个假的 page，捕获注册的 request handler。
function createFakePage() {
  const handlers = { request: [] }
  const page = {
    setRequestInterception: vi.fn().mockResolvedValue(undefined),
    on: vi.fn((event, fn) => {
      ;(handlers[event] ||= []).push(fn)
    }),
    goto: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    _handlers: handlers
  }
  return page
}

function createFakeBrowser(page) {
  return {
    newPage: vi.fn().mockResolvedValue(page)
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('setDomainLocalStorage', () => {
  it('新建页面、开启拦截、导航到目标 url 并最终关闭', async () => {
    const page = createFakePage()
    const browser = createFakeBrowser(page)

    await setDomainLocalStorage(browser, 'https://target.example/', { a: '1' })

    expect(browser.newPage).toHaveBeenCalledTimes(1)
    expect(page.setRequestInterception).toHaveBeenCalledWith(true)
    expect(page.goto).toHaveBeenCalledWith('https://target.example/')
    expect(page.close).toHaveBeenCalledTimes(1)
  })

  it('注册的 request handler 以 200 / text-plain / ":)" 应答，短路真实网络', async () => {
    const page = createFakePage()
    const browser = createFakeBrowser(page)

    await setDomainLocalStorage(browser, 'https://target.example/', {})

    const handler = page._handlers.request[0]
    expect(handler).toBeTypeOf('function')

    const req = { respond: vi.fn() }
    handler(req)

    expect(req.respond).toHaveBeenCalledWith({
      status: 200,
      contentType: 'text/plain',
      body: ':)'
    })
  })

  it('以 kv 为参数调用 evaluate，注入函数把每个键写入 localStorage', async () => {
    const page = createFakePage()
    const browser = createFakeBrowser(page)
    const kv = { token: 'abc', uid: '42' }

    await setDomainLocalStorage(browser, 'https://target.example/', kv)

    expect(page.evaluate).toHaveBeenCalledTimes(1)
    const [injectedFn, passedKv] = page.evaluate.mock.calls[0]
    expect(passedKv).toBe(kv)
    expect(injectedFn).toBeTypeOf('function')

    // 在受控环境中执行注入函数，验证其对 localStorage 的写入行为。
    const store = {}
    const fakeLocalStorage = {
      setItem: vi.fn((k, v) => {
        store[k] = v
      })
    }
    vi.stubGlobal('localStorage', fakeLocalStorage)
    try {
      injectedFn(kv)
    } finally {
      vi.unstubAllGlobals()
    }

    expect(fakeLocalStorage.setItem).toHaveBeenCalledTimes(2)
    expect(fakeLocalStorage.setItem).toHaveBeenCalledWith('token', 'abc')
    expect(fakeLocalStorage.setItem).toHaveBeenCalledWith('uid', '42')
    expect(store).toEqual({ token: 'abc', uid: '42' })
  })

  it('kv 为空对象时注入函数不写任何键', async () => {
    const page = createFakePage()
    const browser = createFakeBrowser(page)

    await setDomainLocalStorage(browser, 'https://target.example/', {})

    const [injectedFn] = page.evaluate.mock.calls[0]
    const fakeLocalStorage = { setItem: vi.fn() }
    vi.stubGlobal('localStorage', fakeLocalStorage)
    try {
      injectedFn({})
    } finally {
      vi.unstubAllGlobals()
    }
    expect(fakeLocalStorage.setItem).not.toHaveBeenCalled()
  })
})
