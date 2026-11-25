import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { createNextJobListPageWaiter } from './job-list-page-waiter.mjs'

function createFakePage() {
  return new EventEmitter()
}

function createRequest(url) {
  return { url: () => url }
}

function createResponse(request) {
  return { request: () => request }
}

const isJobListRequest = (request) => request.url().includes('/joblist.json')

describe('createNextJobListPageWaiter', () => {
  it('只认匹配的 joblist 请求，并等它对应的响应', async () => {
    const page = createFakePage()
    const waiter = createNextJobListPageWaiter({
      page,
      isJobListRequest,
      responseTimeoutMs: 1000
    })
    const request = createRequest(
      'https://www.zhipin.com/wapi/zpgeek/search/joblist.json?page=2'
    )
    const response = createResponse(request)

    page.emit('request', createRequest('https://www.zhipin.com/wapi/zpgeek/other.json'))
    expect(waiter.hasRequest).toBe(false)

    page.emit('request', request)
    expect(waiter.hasRequest).toBe(true)

    // 别的请求先把 response 发回来，不能误命中
    page.emit('response', createResponse(createRequest('https://example.com/x')))
    expect(waiter.settled).toBe(false)

    page.emit('response', response)
    await expect(waiter.promise).resolves.toBe(response)
    expect(page.listenerCount('request')).toBe(0)
    expect(page.listenerCount('response')).toBe(0)
  })

  it('拿到请求之后才注册 response 监听，不会错过同一请求的响应', async () => {
    const page = createFakePage()
    const waiter = createNextJobListPageWaiter({
      page,
      isJobListRequest,
      responseTimeoutMs: 1000
    })
    const request = createRequest('https://www.zhipin.com/wapi/zpgeek/search/joblist.json')
    page.emit('request', request)
    expect(page.listenerCount('request')).toBe(0)
    expect(page.listenerCount('response')).toBe(1)
    page.emit('response', createResponse(request))
    await expect(waiter.promise).resolves.toBeTruthy()
  })

  it('响应超时会 reject', async () => {
    const page = createFakePage()
    const waiter = createNextJobListPageWaiter({
      page,
      isJobListRequest,
      responseTimeoutMs: 10
    })
    page.emit('request', createRequest('https://www.zhipin.com/wapi/zpgeek/search/joblist.json'))
    await expect(waiter.promise).rejects.toThrow('JOB_LIST_RESPONSE_TIMEOUT')
    expect(page.listenerCount('request')).toBe(0)
    expect(page.listenerCount('response')).toBe(0)
  })

  it('dispose 清掉监听器，之后不再接受请求', () => {
    const page = createFakePage()
    const waiter = createNextJobListPageWaiter({
      page,
      isJobListRequest,
      responseTimeoutMs: 1000
    })
    waiter.dispose()
    expect(page.listenerCount('request')).toBe(0)
    page.emit('request', createRequest('https://www.zhipin.com/wapi/zpgeek/search/joblist.json'))
    expect(waiter.hasRequest).toBe(false)
  })

  it('参数不合法时直接抛错', () => {
    expect(() => createNextJobListPageWaiter({ page: {}, isJobListRequest })).toThrow(TypeError)
    expect(() =>
      createNextJobListPageWaiter({ page: createFakePage(), isJobListRequest: null })
    ).toThrow(TypeError)
  })
})
