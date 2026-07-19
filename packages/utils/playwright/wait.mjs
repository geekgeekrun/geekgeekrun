// Playwright 版 waitForPage：等价 utils/puppeteer/wait.mjs（其基于 browser.pages()）。
// Playwright 页面隶属 context，故以 context.pages() 轮询 + context.on('page') 事件双驱动，
// 命中 predicate 的页面即返回；超时则 reject。从后往前遍历（优先最新页面）。
export async function waitForPage(context, predicate, { polling = 1000, timeout = 10 * 1000 } = {}) {
  return await new Promise((resolve, reject) => {
    let settled = false

    const finish = (action) => {
      if (settled) return
      settled = true
      clearInterval(intervalTimer)
      clearTimeout(timeoutTimer)
      context.off('page', onPage)
      action()
    }

    const check = async () => {
      const pages = context.pages()
      for (let i = pages.length - 1; i >= 0; i--) {
        const currentPage = pages[i]
        try {
          if (await predicate(currentPage)) {
            finish(() => resolve(currentPage))
            return
          }
        } catch {
          // 页面可能已关闭 / 正在导航，忽略后继续
        }
      }
    }

    const onPage = () => {
      void check()
    }

    const timeoutTimer = setTimeout(
      () => finish(() => reject(new Error(`waitForPage timeout after ${timeout} ms`))),
      timeout
    )
    const intervalTimer = setInterval(() => {
      void check()
    }, polling)

    context.on('page', onPage)
    void check()
  })
}
