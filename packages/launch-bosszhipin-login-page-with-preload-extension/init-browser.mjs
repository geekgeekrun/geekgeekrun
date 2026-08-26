// Playwright 浏览器基座（登录路径正式引擎）——与 Puppeteer 侧的 initPuppeteer 并存，互不影响。
//
// 反检测装配（按浏览器分流，见下方「Firefox 差异」）：
//   - Chromium：playwright-extra 复用 puppeteer-extra-plugin-stealth（与 Puppeteer 侧同一插件）
//     + laodeng（addInitScript）+ 可选原生 userAgent。
//   - Firefox：**不走** playwright-extra + stealth。puppeteer-extra-plugin-stealth 以 Chromium
//     为主：它注入的 Chromium 启动参数（如 --disable-blink-features=AutomationControlled）会被
//     Firefox 当作 URL 打开（表现为多出一个 http://automationcontrolled 窗口），且其
//     user-agent-override evasion（依赖 CDP）在 Firefox 抛错。故 Firefox 用原生
//     playwright.firefox，反检测依赖 laodeng（addInitScript）+ 原生 context 选项。
//     ——关键结论（源自迁移试点）：stealth 无法“开箱”跨到 Firefox。
//
// anonymize-ua 无 playwright-extra 对应插件：统一改用原生 newContext({ userAgent })，
// 语义对齐旧 makeWindows:false——默认不伪造平台、沿用原生（非 headless）UA，仅在需要时
// 以显式 userAgent 覆盖并剥离 "Headless" 痕迹。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { firefox } from 'playwright'
import playwrightExtra from 'playwright-extra'
import StealthPlugin from 'puppeteer-extra-plugin-stealth'
import { applyLaodeng } from '@geekgeekrun/puppeteer-extra-plugin-laodeng/playwright.mjs'

const { chromium: chromiumExtra } = playwrightExtra

// Chromium 的 stealth 插件只装配一次（playwright-extra 的 use 是引擎级、全局副作用）。
let chromiumStealthApplied = false

/** 剥离 UA 中的 "Headless" 痕迹（保留其余平台/版本 token）。 */
export function sanitizeUserAgent(ua) {
  if (typeof ua !== 'string') return ua
  return ua.replace(/HeadlessChrome/gi, 'Chrome').replace(/\bHeadless\b/gi, '').trim()
}

// navigator.webdriver 隐藏：Chromium 由 stealth 覆盖；Firefox 走原生引擎，需手写此 evasion
// （Playwright 会把 navigator.webdriver 置 true）。返回 false 与真实浏览器一致。
const hideWebdriverScript = () => {
  const spoof = { get: () => false, configurable: true }
  try {
    Object.defineProperty(navigator, 'webdriver', spoof)
  } catch (_) {}
  try {
    const proto = Object.getPrototypeOf(navigator)
    if (proto && Object.getOwnPropertyDescriptor(proto, 'webdriver')) {
      Object.defineProperty(proto, 'webdriver', spoof)
    }
  } catch (_) {}
}

/**
 * 启动 Playwright 基座。
 * @param {object} [opts]
 * @param {'chromium'|'firefox'} [opts.browserType='chromium']
 * @param {boolean} [opts.headless=false]
 * @param {string} [opts.executablePath] 指定浏览器可执行文件路径。用于**打包后复用用户已装
 *   Chrome**（避免依赖 Playwright 自带浏览器下载）。仅 Chromium 生效——Firefox 需 Playwright
 *   自带的 juggler 构建，无法用任意系统 Firefox（打包内 Firefox 支持留待「浏览器管理」变更）。
 * @param {string} [opts.userAgent] 显式 UA；缺省时不覆盖（用原生非 headless UA）。
 * @param {string[]} [opts.enableExtensions] 需预加载的 Chrome 扩展目录（如 EditThisCookie）。
 *   仅 Chromium 生效：Playwright 加载扩展只能经 `launchPersistentContext` + `--load-extension`，
 *   且需非 headless。Firefox 不支持 Chrome 扩展（忽略）。
 * @param {object} [opts.launchOptions] 透传给 engine.launch 的额外参数。
 * @param {object} [opts.contextOptions] 透传给 browser.newContext 的额外参数。
 * @returns {Promise<{browser, context, browserType}>} 扩展模式下 browser 可能为 context.browser()（持久化上下文）。
 */
export async function initBrowser({
  browserType = 'chromium',
  headless = false,
  executablePath,
  userAgent,
  enableExtensions = [],
  launchOptions = {},
  contextOptions = {}
} = {}) {
  const uaOption = userAgent ? { userAgent: sanitizeUserAgent(userAgent) } : {}
  const wantExtensions =
    browserType === 'chromium' && Array.isArray(enableExtensions) && enableExtensions.length > 0

  let browser = null
  let context

  if (browserType === 'chromium') {
    if (!chromiumStealthApplied) {
      const stealth = StealthPlugin()
      // 禁用 user-agent-override evasion：它依赖独立插件 puppeteer-extra-plugin-user-preferences，
      // 打包后 playwright-extra 动态 require 该依赖会失败（"Plugin dependency not found" → 浏览器拉不起来）。
      // 我们本就通过 newContext({ userAgent }) 设置 UA，故禁用它无功能损失。
      stealth.enabledEvasions.delete('user-agent-override')
      chromiumExtra.use(stealth)
      chromiumStealthApplied = true
    }
    if (wantExtensions) {
      // 加载 Chrome 扩展（如 EditThisCookie）：Playwright 仅经持久化上下文 + --load-extension 支持，
      // 且必须非 headless。用临时 user-data-dir 起一个持久化上下文。
      //
      // 关键修复：Playwright 默认会传递多个禁用扩展的参数（不仅是 --disable-extensions），
      // 仅移除 --disable-extensions 不够。必须通过 ignoreDefaultArgs: true 完全接管参数，
      // 手动提供 Chrome 运行所需的最小参数集 + 扩展加载参数。
      const paths = enableExtensions.join(',')
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-pw-login-'))
      context = await chromiumExtra.launchPersistentContext(userDataDir, {
        headless: false,
        ...(executablePath ? { executablePath } : {}),
        ...uaOption,
        ignoreDefaultArgs: true,
        ...launchOptions,
        args: [
          '--user-data-dir=' + userDataDir,
          '--no-first-run',
          '--no-default-browser-check',
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-blink-features=AutomationControlled',
          `--disable-extensions-except=${paths}`,
          `--load-extension=${paths}`,
          '--flag-switches-begin',
          '--flag-switches-end',
          'about:blank',
          ...(launchOptions.args ?? [])
        ],
        ...contextOptions
      })
      browser = context.browser()
    } else {
      browser = await chromiumExtra.launch({
        headless,
        ...(executablePath ? { executablePath } : {}),
        ...launchOptions
      })
      context = await browser.newContext({ ...uaOption, ...contextOptions })
    }
  } else if (browserType === 'firefox') {
    // 原生 firefox：不引入 stealth 的 Chromium 专属启动参数/evasion（见文件头说明）。
    // 注意：executablePath 对 Firefox 无效——Playwright Firefox 需其自带 juggler 构建。
    browser = await firefox.launch({ headless, ...launchOptions })
    context = await browser.newContext({ ...uaOption, ...contextOptions })
  } else {
    throw new Error(`initBrowser: unsupported browserType "${browserType}" (chromium | firefox)`)
  }

  // laodeng：evaluateOnNewDocument → context.addInitScript（覆盖当前/未来页面，两浏览器通用）
  await applyLaodeng(context)

  // Firefox 原生引擎缺少 stealth 的 webdriver 隐藏，手动补一枚 evasion（Chromium 已由 stealth 覆盖）
  if (browserType === 'firefox') {
    await context.addInitScript(hideWebdriverScript)
  }

  return { browser, context, browserType }
}
