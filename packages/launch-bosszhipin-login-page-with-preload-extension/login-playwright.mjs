// Playwright 登录采集（自包含，可独立运行）——登录启动器的正式采集入口。
//
// 刻意与 Puppeteer 版 index.mjs 解耦：index.mjs 顶层 import 了 geek-auto 的 index.mjs
// （其间接依赖 @geekgeekrun/sqlite-plugin —— 一个由宿主 app 提供的“隐式依赖”），
// 会把整条 Puppeteer/sqlite 链拖进来。本模块只依赖：
//   - initBrowser（本包 Playwright 基座）
//   - utils/playwright/blockNavigation（纯 page API）
//   - geek-auto 的 runtime-file-utils（仅依赖 @geekgeekrun/utils，无 sqlite）
//   - @geekgeekrun/utils/sleep
// 从而可用 `node run-login.mjs` 独立跑通，满足试点“自包含”目标。
import { EventEmitter } from 'node:events'
import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import { blockNavigation } from '@geekgeekrun/utils/playwright/block-navigation.mjs'
import { toAppCookieList } from '@geekgeekrun/utils/playwright/cookie.mjs'
import { writeStorageFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { initBrowser } from '@geekgeekrun/utils/playwright/init-browser.mjs'

export const loginEventBus = new EventEmitter()

// 与 Puppeteer 版 main 等价的登录采集全链路，走 Playwright 基座。
// 凭据用 context.cookies() 自动采集（不依赖扩展、可跨浏览器）；EditThisCookie 扩展作为
// Chromium-only 便利项按需预加载（经 enableExtensions；沿用本包「预加载扩展」的既有 UX）。
export async function mainWithPlaywright({
  browserType = 'chromium',
  executablePath,
  enableExtensions = []
} = {}) {
  const { browser, context } = await initBrowser({
    browserType,
    executablePath,
    enableExtensions,
    headless: false
  })

  const closeContext = async () => {
    try {
      if (browser) await browser.close()
      else await context.close()
    } catch {
      // ignore
    }
  }

  // 关闭多余标签页（Playwright：context 'page' 事件；保留首个页面）
  const closeAttachedSet = new WeakSet()
  context.on('page', (newPage) => {
    const pages = context.pages()
    if (pages.indexOf(newPage) >= 1 && !closeAttachedSet.has(newPage)) {
      closeAttachedSet.add(newPage)
      newPage.once('domcontentloaded', () => {
        newPage.close().catch(() => {})
      })
    }
  })

  // 持久化上下文（加载扩展时）会自带初始页面；否则新建一个
  const page = context.pages()[0] ?? (await context.newPage())

  page.once('close', async () => {
    await closeContext()
    try {
      const electron = await import('electron')
      electron.app?.quit?.()
    } catch {
      // 非 Electron 环境忽略
    }
  })

  await blockNavigation(page, (req) => !req.url().startsWith('https://www.zhipin.com'))
  await page.goto('https://www.zhipin.com/web/user/')

  const loginSuccessPromiseList = [
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/loginConfirm'),
      { timeout: 0 }
    ),
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/dispatcher'),
      { timeout: 0 }
    ),
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/login/phoneV2'),
      { timeout: 0 }
    )
  ]

  // 登录成功后走 Playwright 惯用、容忍重定向链的等待（不用已废弃的 waitForNavigation——
  // 它在跳转被后续重定向 supersede 时会抛 NS_BINDING_ABORTED）。
  const onZhipinHome = (u) => {
    const s = u.toString()
    return s.startsWith('https://www.zhipin.com') && !s.includes('/web/common/security-check')
  }

  Promise.race(loginSuccessPromiseList)
    .then(async () => {
      // 登录后页面会自行跳转；等其稳定
      await page.waitForLoadState('load').catch(() => {})
      await sleep(2000)
      // 回到主站（点首页 logo；无则直接 goto），并等 URL 落到 zhipin 主站、离开 security-check
      const headerLogoAnchorHandler = await page.$('.header-home-logo')
      if (headerLogoAnchorHandler) {
        await headerLogoAnchorHandler.click().catch(() => {})
      } else {
        await page.goto('https://www.zhipin.com/').catch(() => {})
      }
      await page.waitForURL(onZhipinHome, { timeout: 0 }).catch(() => {})
      await page.waitForLoadState('load').catch(() => {})
      await sleep(2000)
      // 采集：cookie 用 context.cookies()（不依赖扩展）；localStorage 用 page.evaluate。
      // 落盘格式对齐现有 storeStorage：boss-cookies.json 为 cookie 数组、
      // boss-local-storage.json 为扁平 {k:v}。
      const [rawCookies, localStorage] = await Promise.all([
        context.cookies(),
        page.evaluate(() => JSON.stringify(window.localStorage)).then((res) => JSON.parse(res))
      ])
      // 补齐 session 等字段，通过应用侧 checkCookieListFormat（Playwright 原始输出缺 session）
      const cookies = toAppCookieList(rawCookies)
      loginEventBus.emit('cookie-collected', cookies)
      return Promise.all([
        writeStorageFile('boss-cookies.json', cookies),
        writeStorageFile('boss-local-storage.json', localStorage)
      ])
    })
    .catch((err) => {
      let currentUrl = '?'
      try {
        currentUrl = page.url()
      } catch {
        // page 可能已关闭
      }
      console.log('登录采集流程出错：', err, '\n当前页面 URL：', currentUrl)
    })
}
