import { describe, it, expect, vi } from 'vitest'
import { setDomainLocalStorage } from './local-storage.mjs'

function createFakeContext() {
  let routeHandler = null
  const page = {
    route: vi.fn(async (_pattern, fn) => {
      routeHandler = fn
    }),
    goto: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    _invokeRoute: (route) => routeHandler(route)
  }
  const context = {
    newPage: vi.fn().mockResolvedValue(page)
  }
  return { context, page }
}

describe('setDomainLocalStorage(playwright)', () => {
  it('新建页面、拦截请求、导航到 url 并注入 localStorage 后关闭', async () => {
    const { context, page } = createFakeContext()
    const kv = { a: '1', b: '2' }

    await setDomainLocalStorage(context, 'https://www.zhipin.com/', kv)

    expect(context.newPage).toHaveBeenCalledTimes(1)
    expect(page.route).toHaveBeenCalledWith('**/*', expect.any(Function))
    expect(page.goto).toHaveBeenCalledWith('https://www.zhipin.com/')
    expect(page.evaluate).toHaveBeenCalledWith(expect.any(Function), kv)
    expect(page.close).toHaveBeenCalledTimes(1)
  })

  it('拦截 handler 用 route.fulfill 伪造 200 文本响应', async () => {
    const { context, page } = createFakeContext()
    await setDomainLocalStorage(context, 'https://www.zhipin.com/', {})

    const route = { fulfill: vi.fn().mockResolvedValue(undefined) }
    await page._invokeRoute(route)

    expect(route.fulfill).toHaveBeenCalledWith({
      status: 200,
      contentType: 'text/plain',
      body: ':)'
    })
  })

  it('注入函数确实把 kv 写入 localStorage（脱离浏览器执行注入函数体）', async () => {
    const { context, page } = createFakeContext()
    const store = {}
    // 用一个最小的 localStorage 替身跑一遍 evaluate 的注入函数，验证逻辑本身
    page.evaluate = vi.fn(async (fn, kv) => {
      globalThis.localStorage = { setItem: (k, v) => (store[k] = v) }
      try {
        fn(kv)
      } finally {
        delete globalThis.localStorage
      }
    })

    await setDomainLocalStorage(context, 'https://x', { foo: 'bar', n: '42' })
    expect(store).toEqual({ foo: 'bar', n: '42' })
  })
})
