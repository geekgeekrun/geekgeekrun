/**
 * 等待「下一次职位列表翻页请求」及其响应。
 *
 * 列表下滚时，BOSS 会先发 `joblist` 请求，再返回新一页。这里按「一页一个
 * waiter」注册/注销监听：拿到匹配的 request 后立刻摘掉 request 监听，只等
 * 该 request 对应的 response；resolve 或 dispose 时把 response 监听一并清掉。
 *
 * 迁移 Playwright 时踩过的坑：旧代码 `page.off(reqHandler)` 在 Puppeteer 下
 * 是无效调用，监听器会一直留着；改成 Playwright 要求的 `(event, handler)`
 * 后监听器真的被移除，第二页之后就不再等待，列表会一路滚到底。把生命周期
 * 收进这个模块，避免再出现「单参 off 在 Puppeteer 里恰好没生效」的隐式依赖。
 */

export const DEFAULT_JOB_LIST_RESPONSE_TIMEOUT_MS = 60_000

export function createNextJobListPageWaiter({
  page,
  isJobListRequest,
  responseTimeoutMs = DEFAULT_JOB_LIST_RESPONSE_TIMEOUT_MS
}) {
  if (!page || typeof page.on !== 'function' || typeof page.off !== 'function') {
    throw new TypeError('createNextJobListPageWaiter: page 必须实现 on/off')
  }
  if (typeof isJobListRequest !== 'function') {
    throw new TypeError('createNextJobListPageWaiter: isJobListRequest 必须是函数')
  }

  let requestSeen = false
  let settled = false
  let requestHandler = null
  let responseHandler = null
  let timer = null
  let resolvePromise
  let rejectPromise

  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve
    rejectPromise = reject
  })
  // 超时且调用方已经不再 await 时，避免 unhandledRejection；正常 await 仍会收到 rejection。
  promise.catch(() => void 0)

  function removeRequestHandler() {
    if (!requestHandler) return
    page.off('request', requestHandler)
    requestHandler = null
  }

  function removeResponseHandler() {
    if (!responseHandler) return
    page.off('response', responseHandler)
    responseHandler = null
  }

  function clearTimer() {
    if (!timer) return
    clearTimeout(timer)
    timer = null
  }

  function cleanup() {
    removeRequestHandler()
    removeResponseHandler()
    clearTimer()
  }

  function settle(kind, value) {
    if (settled) return
    settled = true
    cleanup()
    if (kind === 'resolve') resolvePromise(value)
    else rejectPromise(value)
  }

  requestHandler = (request) => {
    if (settled || requestSeen) return
    if (!isJobListRequest(request)) return
    requestSeen = true
    // 一页只认第一个匹配请求；后续请求留给下一次翻页。
    removeRequestHandler()
    responseHandler = (response) => {
      if (settled) return
      if (response.request() !== request) return
      settle('resolve', response)
    }
    page.on('response', responseHandler)
    if (responseTimeoutMs > 0) {
      timer = setTimeout(() => {
        settle('reject', new Error('JOB_LIST_RESPONSE_TIMEOUT'))
      }, responseTimeoutMs)
      timer.unref?.()
    }
  }
  page.on('request', requestHandler)

  return {
    promise,
    get hasRequest() {
      return requestSeen
    },
    get settled() {
      return settled
    },
    /**
     * 放弃等待。promise 保持 pending，调用方不应在 dispose 之后 await 它。
     * 用于「已经到列表底部、不会再发翻页请求」的分支。
     */
    dispose() {
      if (settled) return
      settled = true
      cleanup()
    }
  }
}
