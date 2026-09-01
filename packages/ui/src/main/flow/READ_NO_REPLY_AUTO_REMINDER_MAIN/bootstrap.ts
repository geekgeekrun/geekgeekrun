/**
 * READ_NO_REPLY_AUTO_REMINDER_MAIN 的 Playwright 迁移版 bootstrap。
 *
 * 与 Puppeteer 版差异：
 *   - initBrowser 显式传 executablePath（不再设 PUPPETEER_EXECUTABLE_PATH 环境变量）
 *   - ignoreHTTPSErrors / viewport 放到 contextOptions（Playwright 里它们是 context 选项）
 *   - devtools: NODE_ENV==='development' 改为 launchOptions.args: ['--auto-open-devtools-for-tabs']
 *     （Playwright 没有 Puppeteer devtools 选项）
 *   - cookie 注入：page.setCookie 循环 + sameSite='unspecified' 剥离 →
 *     context.addCookies(toPlaywrightCookieList(bossCookies))
 *   - localStorage 注入用 Playwright 版 setDomainLocalStorage（context 级）
 */
import type { Browser, BrowserContext, Page } from 'playwright'
import { initBrowser } from '@geekgeekrun/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs'
import { readStorageFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { setDomainLocalStorage } from '@geekgeekrun/utils/playwright/local-storage.mjs'
import { toPlaywrightCookieList } from '@geekgeekrun/utils/playwright/cookie.mjs'
import { waitForPage } from '@geekgeekrun/utils/playwright/wait.mjs'
import { pageMapByName } from './index'

const localStoragePageUrl = `https://www.zhipin.com/desktop/`
const bossChatUiUrl = `https://www.zhipin.com/web/geek/chat`

/**
 * 起 Playwright chromium + context。
 * @param executablePath 浏览器可执行文件路径（打包后复用用户已装 Chrome）
 */
export async function bootstrap(executablePath: string): Promise<{ browser: Browser; context: BrowserContext }> {  const { browser, context } = await initBrowser({
    browserType: 'chromium',
    executablePath,
    headless: false,
    launchOptions: {
      args: process.env.NODE_ENV === 'development'
        ? ['--auto-open-devtools-for-tabs']
        : []
    },
    contextOptions: {
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 800 }
    }
  })

  return { browser, context }
}

export async function launchBoss(context: BrowserContext): Promise<Page> {
  const bossCookies = readStorageFile('boss-cookies.json') ?? []
  const bossLocalStorage = readStorageFile('boss-local-storage.json') ?? {}

  // cookie 批量注入；转换剥离 Playwright 不认的 sameSite 值（如 'unspecified'）
  await context.addCookies(toPlaywrightCookieList(bossCookies))
  await setDomainLocalStorage(context, localStoragePageUrl, bossLocalStorage)

  const page = await context.newPage()
  try {
    await page.goto(bossChatUiUrl, { timeout: 0 })
  } catch (error: any) {
    if (error?.message?.startsWith?.('net::ERR_INTERNET_DISCONNECTED')) {
      throw new Error('ERR_INTERNET_DISCONNECTED')
    }
    throw error
  }

  pageMapByName['boss'] = page
  // Page 关闭时清引用；别去杀 browser 进程——Playwright 不暴露进程句柄
  page.once('close', () => {
    if (pageMapByName['boss'] === page) {
      pageMapByName['boss'] = null
    }
  })
  return page
}
