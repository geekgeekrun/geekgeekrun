// Puppeteer 版 localStorage 注入。
//
// 为什么这个文件还在：`utils/puppeteer/` 其余模块（block-navigation / wait）已随
// Playwright 迁移删除，但 `packages/geek-auto-start-chat-with-boss/index.mjs`
// **仍是 Puppeteer 流程**（它用 `page.setCookie`、`puppeteer-extra`），是仓库里
// 唯一的 Puppeteer 消费方。它需要的是 `browser` 入参的这一版，
// 而不是 `utils/playwright/local-storage.mjs` 的 `context` 版——两者签名不兼容。
//
// 删除本文件的前提是：自动开聊主脚本也迁到 Playwright。在那之前，
// 「utils/puppeteer 已无消费方」这个判断是**错的**（见 2026-09 的评审 D1：
// 上一次就是这么判断的，结果 UI 构建直接断了）。
export const setDomainLocalStorage = async (browser, url, kv) => {
  const page = await browser.newPage()
  await page.setRequestInterception(true)
  page.on('request', (r) => {
    r.respond({
      status: 200,
      contentType: 'text/plain',
      body: ':)'
    })
  })
  await page.goto(url)
  await page.evaluate((kv) => {
    Object.keys(kv).forEach((k) => {
      localStorage.setItem(k, kv[k])
    })
  }, kv)
  await page.close()
}
