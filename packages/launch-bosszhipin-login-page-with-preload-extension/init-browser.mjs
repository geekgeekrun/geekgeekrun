// Playwright 浏览器基座（试点）——与 Puppeteer 侧的 initPuppeteer 并存，互不影响。
//
// 反检测装配：
//   - playwright-extra 复用 puppeteer-extra-plugin-stealth（与 Puppeteer 侧同一插件）。
//   - laodeng 以其 Playwright 变体（addInitScript）应用到 context。
//   - anonymize-ua 无 playwright-extra 对应插件：改用 Playwright 原生 newContext({ userAgent })。
//     语义对齐旧 `makeWindows:false`——默认不伪造平台，沿用浏览器原生（非 headless）UA；
//     仅在需要时以显式 userAgent 覆盖，并剥离可能出现的 "Headless" 痕迹。
//
// 支持 Chromium 与 Firefox（决策：先覆盖跨浏览器动机，WebKit 暂不纳入）。
import playwrightExtra from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
import { applyLaodeng } from '@geekgeekrun/puppeteer-extra-plugin-laodeng/playwright.mjs'

const { chromium, firefox } = playwrightExtra
const engines = { chromium, firefox }

// 每个引擎只装配一次 stealth 插件（playwright-extra 的 use 是引擎级、全局副作用）。
const stealthAppliedEngines = new Set()

/** 剥离 UA 中的 "Headless" 痕迹（保留其余平台/版本 token）。 */
export function sanitizeUserAgent(ua) {
  if (typeof ua !== 'string') return ua
  return ua.replace(/HeadlessChrome/gi, 'Chrome').replace(/\bHeadless\b/gi, '').trim()
}

/**
 * 启动 Playwright 基座。
 * @param {object} [opts]
 * @param {'chromium'|'firefox'} [opts.browserType='chromium']
 * @param {boolean} [opts.headless=false]
 * @param {string} [opts.userAgent] 显式 UA；缺省时不覆盖（用原生非 headless UA）。
 * @param {object} [opts.launchOptions] 透传给 engine.launch 的额外参数。
 * @param {object} [opts.contextOptions] 透传给 browser.newContext 的额外参数。
 * @returns {Promise<{engine, browser, context}>}
 */
export async function initBrowser({
  browserType = 'chromium',
  headless = false,
  userAgent,
  launchOptions = {},
  contextOptions = {}
} = {}) {
  const engine = engines[browserType]
  if (!engine) {
    throw new Error(`initBrowser: unsupported browserType "${browserType}" (chromium | firefox)`)
  }

  if (!stealthAppliedEngines.has(browserType)) {
    engine.use(StealthPlugin())
    stealthAppliedEngines.add(browserType)
  }

  const browser = await engine.launch({ headless, ...launchOptions })
  const context = await browser.newContext({
    ...(userAgent ? { userAgent: sanitizeUserAgent(userAgent) } : {}),
    ...contextOptions
  })

  // laodeng：evaluateOnNewDocument → context.addInitScript（覆盖当前/未来页面）
  await applyLaodeng(context)

  return { engine, browser, context }
}
