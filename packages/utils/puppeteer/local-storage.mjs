// 去留：仍被未迁移的 Puppeteer 路径使用（READ_NO_REPLY_AUTO_REMINDER_MAIN/bootstrap.ts、
// geek-auto-start-chat-with-boss/index.mjs）。等这两条路径迁到 Playwright 后，连同单测一并删除，
// 改用 utils/playwright/local-storage.mjs（context 版）。
export const setDomainLocalStorage = async (browser, url, kv) => {
  const page = await browser.newPage();
  await page.setRequestInterception(true);
  page.on('request', r => {
    r.respond({
      status: 200,
      contentType: 'text/plain',
      body: ':)',
    });
  });
  await page.goto(url);
  await page.evaluate(kv => {
    Object.keys(kv).forEach(k => {
      localStorage.setItem(k, kv[k]);
    })
  }, kv);
  await page.close();
};