
import {
  initPuppeteer
} from '@geekgeekrun/geek-auto-start-chat-with-boss/index.mjs'
import {
  sleep,
  sleepWithRandomDelay
} from '@geekgeekrun/utils/sleep.mjs'
import { blockNavigation } from '@geekgeekrun/utils/puppeteer/block-navigation.mjs'
import { blockNavigation as blockNavigationPlaywright } from '@geekgeekrun/utils/playwright/block-navigation.mjs'
import {
  writeStorageFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

import JSON5 from 'json5'
import url from 'url';
import {
  runtimeFolderPath,
  ensureEditThisCookie,
  editThisCookieExtensionPath,
} from './utils.mjs'
import { initBrowser } from './init-browser.mjs'

import { EventEmitter } from 'node:events'

export const loginEventBus = new EventEmitter()

const __dirname = url.fileURLToPath(new URL('.', import.meta.url))

export async function main() {
  await ensureEditThisCookie()
  const { puppeteer } = await initPuppeteer()
  const browser = await puppeteer.launch({
    headless: false,
    pipe: true,
    enableExtensions: [editThisCookieExtensionPath]
  })

  const closeAttachedSet = new WeakSet()
  browser.on('targetcreated', async function closeNewTabs(target) {
    let targetBrowser = target.browser();
    const pages = await targetBrowser.pages()
    console.log(pages)
    for (let i = 1; i < pages.length; i++) {
      const page = pages[i]
      if (!closeAttachedSet.has(page)) {
        closeAttachedSet.add(page)
        page.once('domcontentloaded', () => {
          page.close()
        })
      }
    }
  })

  const [page] = await browser.pages();

  page.once('close', async () => {
    browser.close()
    const electron = await import('electron')
    electron.app.quit()
  })

  const { dispose: disposeNavigationLock } = await blockNavigation(page, (req) => !req.url().startsWith('https://www.zhipin.com'))
  await page.goto('https://www.zhipin.com/web/user/');

  const loginSuccessPromiseList = [
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/loginConfirm'),
      {
        timeout: 0
      }
    ),
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/qrcode/dispatcher'),
      {
        timeout: 0
      }
    ),
    page.waitForResponse(
      (response) =>
        response.url().startsWith('https://www.zhipin.com/wapi/zppassport/login/phoneV2'),
      { timeout: 0 }
    )
  ]

  Promise.all([
    Promise.race(loginSuccessPromiseList),
    page.waitForNavigation({
      timeout: 0
    }),
  ]).then(async () => {
    await sleep(2000)
    const headerLogoAnchorHandler = await page.$('.header-home-logo')
    return Promise.all([
      headerLogoAnchorHandler ? headerLogoAnchorHandler.click() : page.goto('https://www.zhipin.com/'),
      page.waitForNavigation({
        timeout: 0,
      })
    ])
  }).then(async () => {
    if (
      page.url().startsWith('https://www.zhipin.com/web/common/security-check.html')
    ) {
      await page.waitForNavigation({
        timeout: 0,
      })
    }
    await sleep(2000)
    const cookies = await page.cookies()
    loginEventBus.emit(
      'cookie-collected',
      cookies
    )
    return writeStorageFile('boss-cookies.json', cookies)
  }).catch((err) => {
    console.log(err)
  })
}

// ── Playwright 试点变体（与上方 Puppeteer 版 main 并存）───────────────────────
// 与 main 等价的登录采集全链路，但走 Playwright 基座（initBrowser）。
// 决策 4：不加载 EditThisCookie 扩展，凭据改用 context.cookies() 自动采集，
// 从而不依赖 Chrome 扩展、可跨 Chromium/Firefox。
export async function mainWithPlaywright({ browserType = 'chromium' } = {}) {
  const { browser, context } = await initBrowser({ browserType, headless: false })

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

  const page = await context.newPage()

  page.once('close', async () => {
    await browser.close().catch(() => {})
    try {
      const electron = await import('electron')
      electron.app?.quit?.()
    } catch {
      // 非 Electron 环境忽略
    }
  })

  await blockNavigationPlaywright(page, (req) => !req.url().startsWith('https://www.zhipin.com'))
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

  Promise.all([Promise.race(loginSuccessPromiseList), page.waitForNavigation({ timeout: 0 })])
    .then(async () => {
      await sleep(2000)
      const headerLogoAnchorHandler = await page.$('.header-home-logo')
      return Promise.all([
        headerLogoAnchorHandler
          ? headerLogoAnchorHandler.click()
          : page.goto('https://www.zhipin.com/'),
        page.waitForNavigation({ timeout: 0 })
      ])
    })
    .then(async () => {
      if (page.url().startsWith('https://www.zhipin.com/web/common/security-check.html')) {
        await page.waitForNavigation({ timeout: 0 })
      }
      await sleep(2000)
      // 采集：cookie 用 context.cookies()（不依赖扩展）；localStorage 用 page.evaluate。
      // 落盘格式对齐现有 storeStorage：boss-cookies.json 为 cookie 数组、
      // boss-local-storage.json 为扁平 {k:v}。
      const [cookies, localStorage] = await Promise.all([
        context.cookies(),
        page.evaluate(() => JSON.stringify(window.localStorage)).then((res) => JSON.parse(res))
      ])
      loginEventBus.emit('cookie-collected', cookies)
      return Promise.all([
        writeStorageFile('boss-cookies.json', cookies),
        writeStorageFile('boss-local-storage.json', localStorage)
      ])
    })
    .catch((err) => {
      console.log(err)
    })
}
