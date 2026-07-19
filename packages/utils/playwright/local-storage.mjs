// Playwright 版 localStorage 注入：等价 utils/puppeteer/local-storage.mjs。
// Puppeteer: browser.newPage() + page.setRequestInterception + r.respond 伪造响应
// Playwright: context.newPage() + page.route + route.fulfill 伪造响应
//
// 注意：Playwright 的页面隶属于 context（而非 browser），因此第一个入参是 context。
export const setDomainLocalStorage = async (context, url, kv) => {
  const page = await context.newPage()
  await page.route('**/*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/plain',
      body: ':)'
    })
  )
  await page.goto(url)
  await page.evaluate((kv) => {
    Object.keys(kv).forEach((k) => {
      localStorage.setItem(k, kv[k])
    })
  }, kv)
  await page.close()
}
