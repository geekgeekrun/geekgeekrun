// 去留：仍被未迁移的 Puppeteer 路径使用（READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts）。
// 等该路径迁到 Playwright 后，连同单测一并删除，改用 utils/playwright/wait.mjs（context 版）。
export async function waitForPage(browser, predicate, {
  polling = 1000, timeout = 10 * 1000
} = {}) {
  let intervalTimer = null
  let timeoutTimer = null
  return await new Promise((resolve, reject) => {
    timeoutTimer = setTimeout(
      () => {
        clearInterval(intervalTimer)
        clearInterval(timeoutTimer)
        reject(
          new Error(`waitForPage timeout after ${timeout} ms`)
        )
      },
      timeout
    )
    intervalTimer = setInterval(async () => {
      const allPages = await browser.pages()
      let target = null
      for (let i = allPages.length - 1; i >= 0; i--) {
        const currentPage = allPages[i]
        if (
          await predicate(currentPage)
        ) {
          clearInterval(intervalTimer)
          clearInterval(timeoutTimer)
          resolve(currentPage)
        }
      }
    }, polling)
  })
}