import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

/**
 * 「浏览器初始化测试页面访问」——判断浏览器是否真的能打开页面并渲染。
 *
 * 每次启动浏览器之后、做任何业务动作之前，把下面这张测试页**写到临时目录**，
 * 用 `file://` 打开，检查页面上那个固定元素是否带着约定的标记字符串：
 *
 *   `<strong id="geekgeekrunBrowserInitResult">GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG</strong>`
 *
 * 读得到这串标记，说明浏览器进程起来了、页面能加载、DOM 能求值——这才算「首次初始化成功」。
 * 只是 `launch()` 返回一个对象是不够的：浏览器可能起来就崩、或者渲染进程根本不可用。
 *
 * ## 为什么是每次写入临时文件，而不是包内自带一个 html
 *
 * 页面内容只有这一段固定 HTML，没有必要让它随打包产物走（asar 里的 `file://` 导航不可靠）。
 * 每次启动时写一份到 `os.tmpdir()`，用完即删，开发态与打包态是同一条路径。
 *
 * ## 为什么有 15 秒总超时
 *
 * 「启动 + 打开测试页 + 读到标记」是一个整体：浏览器可能卡在启动、页面可能一直
 * load 不完。用户要求从启动开始到拿到标记最多 15 秒，超时即视为这次初始化失败——
 * 交由退避逻辑关掉浏览器、重启再来。
 */

/** 初始化成功标记——测试页与本模块共用这一个字符串 */
export const BROWSER_INIT_TEST_FLAG = 'GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG'

/** 测试页里承载标记的元素 */
export const BROWSER_INIT_TEST_SELECTOR = '#geekgeekrunBrowserInitResult'

/** 从启动浏览器到读到标记的总时限 */
export const BROWSER_INIT_TIMEOUT_MS = 15_000

/** 每次启动时写到临时目录的测试页内容 */
export const BROWSER_INIT_TEST_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>GeekGeekRun 浏览器初始化测试页</title>
  </head>
  <body>
    <div>
      <div>GeekGeekRun测试页面</div>
      <div>当你看到这个页面，即表示浏览器已经初始化成功</div>
      <strong id="geekgeekrunBrowserInitResult">${BROWSER_INIT_TEST_FLAG}</strong>
    </div>
  </body>
</html>
`

let pageSeq = 0

/**
 * 把测试页写到临时目录，返回可直接用 `file://` 打开的路径。
 *
 * 每次启动都写一份新的（文件名带 pid / 时间戳 / 序号），互不覆盖。
 */
export function writeBrowserInitTestPage(dir = os.tmpdir()) {
  pageSeq += 1
  const pagePath = path.join(
    dir,
    `ggr-browser-init-${process.pid}-${Date.now()}-${pageSeq}.html`
  )
  fs.writeFileSync(pagePath, BROWSER_INIT_TEST_HTML, 'utf-8')
  return pagePath
}

/** 删掉本次写的测试页；删不掉就留着（Windows 上可能仍被占用） */
export function removeBrowserInitTestPage(pagePath) {
  try {
    fs.rmSync(pagePath, { force: true })
  } catch {
    // ignore
  }
}

/**
 * 打开测试页并校验标记。
 *
 * @param {{ goto: (url: string, options?: object) => Promise<unknown>, $eval: (selector: string, fn: (el: Element) => string | null) => Promise<unknown> }} page
 *        Puppeteer / Playwright 的 Page 都满足这两个方法
 * @param {string} pagePath 测试页路径（由 `writeBrowserInitTestPage` 写入）
 * @returns {Promise<boolean>} 标记是否匹配
 */
export async function runBrowserInitTest(page, pagePath) {
  await page.goto(pathToFileURL(pagePath).href, { waitUntil: 'load' })
  const text = await page.$eval(BROWSER_INIT_TEST_SELECTOR, (el) => el.textContent)
  return String(text ?? '').trim() === BROWSER_INIT_TEST_FLAG
}

/**
 * 「启动浏览器 + 初始化测试页校验」的一步到位封装 —— **每个需要自己开浏览器的脚本都走它**。
 *
 * 调用方只需要给出三件事：怎么启动、怎么开一个页面、怎么关。剩下的（写临时测试页、
 * 15 秒总时限、读标记、关页面、删临时文件）都在这里，避免某个脚本漏掉其中一步。
 *
 * 自动开聊（Puppeteer）、已读不回 / 手动逛（Playwright）用的都是这一个入口。
 *
 * **重试与退避不由本函数负责**：它只尝试一次。自动开聊 / 已读不回把它放进
 * `launchWithBackoff`（3 次、5s/10s、耗尽后征询）；手动逛是用户点击触发的一次性动作，
 * 直接调它、失败即提示并结束——不重试，也不会有自动重启。
 *
 * **本函数不做任何浏览器装配。** `start` 必须使用各脚本已经装好插件 / UA 的引擎：
 *   - Puppeteer 侧是 `initPuppeteer()` 装配过的 puppeteer-extra（stealth / laodeng / anonymize-ua）；
 *   - Playwright 侧是 `initBrowser()`（playwright-extra stealth + laodeng `addInitScript`）。
 * 测试页因此跑在**接下来真正要用的那个浏览器配置**里，而不是另起一个裸浏览器——
 * 否则「测试页通过」证明不了实际运行环境可用。
 */
export async function launchBrowserWithInitTest({
  start,
  openPage,
  close,
  timeoutMs = BROWSER_INIT_TIMEOUT_MS,
  onVerified
}) {
  const pagePath = writeBrowserInitTestPage()
  try {
    const handle = await runInitStageWithTimeout({
      timeoutMs,
      start,
      verify: async (h) => {
        const page = await openPage(h)
        try {
          return await runBrowserInitTest(page, pagePath)
        } finally {
          await page.close().catch(() => void 0)
        }
      },
      close
    })
    await onVerified?.(handle)
    return handle
  } finally {
    removeBrowserInitTestPage(pagePath)
  }
}

/** 初始化总超时 */
export class BrowserInitTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`BROWSER_INIT_TIMEOUT_${timeoutMs}`)
    this.name = 'BrowserInitTimeoutError'
    this.code = 'BROWSER_INIT_TIMEOUT'
    this.timeoutMs = timeoutMs
  }
}

/**
 * 跑一次「启动 + 测试页校验」，整体受 `timeoutMs` 约束。
 *
 * 超时或校验失败都会 `close(handle)`：浏览器不能留在后台。
 * 超时发生时如果 `start()` 还没返回，则等它返回后立刻关掉——迟到的浏览器也不许变成孤儿。
 *
 * @param {object} params
 * @param {() => Promise<any>} params.start 启动浏览器，返回句柄
 * @param {(handle: any) => Promise<boolean>} params.verify 打开测试页并校验标记
 * @param {(handle: any) => Promise<void>} params.close 关闭句柄（浏览器 / 浏览器+context）
 * @param {number} [params.timeoutMs]
 */
export async function runInitStageWithTimeout({
  start,
  verify,
  close,
  timeoutMs = BROWSER_INIT_TIMEOUT_MS
}) {
  let handle = null
  let timedOut = false
  let timer

  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      reject(new BrowserInitTimeoutError(timeoutMs))
    }, timeoutMs)
  })

  const work = (async () => {
    const started = await start()
    handle = started
    if (timedOut) {
      // 超时之后才起来的浏览器：关掉它，别让它变成没人认领的进程
      try {
        await close(started)
      } catch {
        // ignore
      }
      throw new BrowserInitTimeoutError(timeoutMs)
    }
    const passed = await verify(started)
    if (!passed) {
      throw new Error('BROWSER_INIT_TEST_FLAG_MISMATCH')
    }
    return started
  })()
  // 超时之后这个 promise 仍会继续跑，它的拒绝无人接收——在这里吞掉
  work.catch(() => void 0)

  try {
    return await Promise.race([work, timeout])
  } catch (err) {
    if (handle) {
      try {
        await close(handle)
      } catch {
        // ignore
      }
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
