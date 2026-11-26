// Playwright 浏览器基座（所有生产浏览器流程的唯一引擎）。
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
import childProcess from 'node:child_process'
import net from 'node:net'
import { chromium, firefox } from 'playwright'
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

const CDP_PORT_FALLBACK_EXECUTABLES = new Set(['360se.exe', '360se6.exe'])

/**
 * 360 安全浏览器的根执行文件是启动器，Playwright 的 --remote-debugging-pipe 启动会超时；
 * 它支持 --remote-debugging-port + CDP，故走端口回退。其它 Chromium 仍走 pipe。
 */
export function isCdpPortFallbackExecutable(executablePath) {
  if (typeof executablePath !== 'string') return false
  const basename = path.basename(executablePath).toLowerCase()
  const winBasename = path.win32.basename(executablePath).toLowerCase()
  return (
    CDP_PORT_FALLBACK_EXECUTABLES.has(basename) ||
    CDP_PORT_FALLBACK_EXECUTABLES.has(winBasename)
  )
}

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => (port ? resolve(port) : reject(new Error('NO_FREE_PORT'))))
    })
  })

const waitForCdpEndpoint = async (port, timeoutMs = 15_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) return
    } catch {
      // wait for the browser to start
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('CDP_ENDPOINT_NOT_READY')
}

const launchChromiumOverCdp = async ({
  executablePath,
  headless,
  userAgent,
  launchOptions,
  contextOptions
}) => {
  const port = await getFreePort()
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-pw-cdp-'))
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    ...(headless ? ['--headless=new'] : []),
    ...(launchOptions.args ?? [])
  ]
  const child = childProcess.spawn(executablePath, args, {
    stdio: 'ignore',
    windowsHide: true
  })
  const cleanup = () => {
    try {
      child.kill()
    } catch {
      // already exited
    }
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true })
    } catch {
      // best effort
    }
  }

  try {
    await waitForCdpEndpoint(port)
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, {
      timeout: 15_000
    })
    browser.on('disconnected', cleanup)
    let context
    try {
      context = await browser.newContext({
        ...(userAgent ? { userAgent } : {}),
        ...contextOptions
      })
    } catch {
      context = browser.contexts()[0]
    }
    if (!context) {
      throw new Error('NO_CDP_CONTEXT')
    }
    return { browser, context }
  } catch (error) {
    cleanup()
    throw error
  }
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
 * 装载解包扩展（EditThisCookie 等）。
 *
 * **不要用 `--load-extension`**：Chrome 137 起品牌版 Google Chrome 已硬编码拒绝该开关
 * （二进制里就写着 "--load-extension is not allowed in Google Chrome, ignoring."，
 * 无 feature flag 可绕过；Chromium / Chrome for Testing / Edge 才仍然认）。Chrome 给出的
 * 替代通道是浏览器级 CDP 命令 `Extensions.loadUnpacked` —— 本仓库 LAUNCH_BOSS_SITE 那条
 * Puppeteer 路径之所以在品牌 Chrome 上能加载扩展，正是因为 puppeteer 的 `enableExtensions`
 * 走的就是这个命令（见 puppeteer-core BrowserLauncher → browser.installExtension）。
 *
 * 前置条件（与 puppeteer 同款配方，实测缺一不可）：
 *   - 必须经 `--remote-debugging-pipe` 连接（Playwright 默认如此；勿用 ignoreDefaultArgs: true
 *     整包丢默认参数，那会连管道一起丢掉）；
 *   - 启动参数里**不能**留 Playwright 默认的 `--disable-extensions`，否则 loadUnpacked 虽返回
 *     扩展 id，但扩展不会真正启用（实测 Chrome 151：chrome://extensions-internals 里查不到）；
 *   - 追加 `--enable-unsafe-extension-debugging`（puppeteer 同样追加）。
 *
 * @param {import('playwright').Browser | null} browser
 * @param {string[]} extensionPaths
 */
async function loadUnpackedExtensions(browser, extensionPaths) {
  if (!browser || !extensionPaths.length) {
    return
  }
  let cdpSession = null
  try {
    cdpSession = await browser.newBrowserCDPSession()
    for (const extensionPath of extensionPaths) {
      await cdpSession.send('Extensions.loadUnpacked', { path: extensionPath })
    }
  } catch (err) {
    // 扩展只是便利项（cookie 采集走 context.cookies()），装不上不致命，但要留下痕迹
    console.error('[initBrowser] 扩展装载失败（Extensions.loadUnpacked）', err)
  } finally {
    await cdpSession?.detach().catch(() => {})
  }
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
 *   仅 Chromium 生效：走持久化上下文 + CDP `Extensions.loadUnpacked`（见 loadUnpackedExtensions），
 *   且需非 headless。装载失败只打日志、不抛错。Firefox 不支持 Chrome 扩展（忽略）。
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
  const useCdpPortFallback =
    browserType === 'chromium' && isCdpPortFallbackExecutable(executablePath)

  let browser = null
  let context

  if (browserType === 'chromium') {
    if (useCdpPortFallback) {
      const launched = await launchChromiumOverCdp({
        executablePath,
        headless,
        userAgent: uaOption.userAgent,
        launchOptions,
        contextOptions
      })
      browser = launched.browser
      context = launched.context
      if (wantExtensions) {
        console.warn('[initBrowser] 360 安全浏览器端口回退不加载扩展')
      }
    } else if (!chromiumStealthApplied) {
      const stealth = StealthPlugin()
      // 禁用 user-agent-override evasion：它依赖独立插件 puppeteer-extra-plugin-user-preferences，
      // 打包后 playwright-extra 动态 require 该依赖会失败（"Plugin dependency not found" → 浏览器拉不起来）。
      // 我们本就通过 newContext({ userAgent }) 设置 UA，故禁用它无功能损失。
      stealth.enabledEvasions.delete('user-agent-override')
      chromiumExtra.use(stealth)
      chromiumStealthApplied = true
    }
    if (!useCdpPortFallback && wantExtensions) {
      // 扩展只存在于**默认（持久化）上下文**里——browser.newContext() 是无痕上下文，扩展在那里
      // 不可用。故用临时 user-data-dir 起一个持久化上下文，且必须非 headless。
      //
      // 切勿改回 ignoreDefaultArgs: true —— Playwright 的默认参数里还有它与浏览器通信必需的
      // --remote-debugging-pipe（见 chromium defaultArgs）。整体丢弃默认参数会让浏览器窗口能开、
      // 但 Playwright 连不上，launch 卡满超时后把浏览器杀掉；且 ignoreAllDefaultArgs 会跳过
      // 持久化上下文默认页面的加载（context.pages() 为空）。这里只精确忽略 --disable-extensions。
      // 目录名里带上 taskId：这是进程组之外的第三道兜底——即便组机制失效，
      // 也还能按命令行匹配定位到这个浏览器是哪一次运行留下的。
      // 本来就是每次新建的临时目录，不影响任何持久化的浏览器资料。
      const taskMarker = process.env.GEEKGEEKRUND_TASK_ID
        ? `${process.env.GEEKGEEKRUND_TASK_ID}-`
        : ''
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `ggr-pw-login-${taskMarker}`))
      context = await chromiumExtra.launchPersistentContext(userDataDir, {
        headless: false,
        ...(executablePath ? { executablePath } : {}),
        ...uaOption,
        ignoreDefaultArgs: ['--disable-extensions'],
        ...launchOptions,
        args: ['--enable-unsafe-extension-debugging', ...(launchOptions.args ?? [])],
        ...contextOptions
      })
      browser = context.browser()
      // 扩展经 CDP 装载（详见 loadUnpackedExtensions 的说明），不是 --load-extension
      await loadUnpackedExtensions(browser, enableExtensions)
    } else if (!useCdpPortFallback) {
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

  // Firefox 原生引擎与 360 安全浏览器端口回退缺少 stealth 的 webdriver 隐藏，手动补一枚 evasion
  if (browserType === 'firefox' || useCdpPortFallback) {
    await context.addInitScript(hideWebdriverScript)
  }

  return { browser, context, browserType }
}
