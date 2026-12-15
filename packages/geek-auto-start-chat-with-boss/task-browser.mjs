import { randomUUID } from 'node:crypto'
import { useBackgroundTaskInput } from './task-page-input.mjs'
import { closeOwnedBrowser } from './browser-cleanup.mjs'
import { browserLaunchError } from './browser-health.mjs'

export const BACKGROUND_WINDOW_ERROR = 'AUTO_CHAT_BACKGROUND_WINDOW_UNAVAILABLE'
const viewport = { width: 1440, height: 760 }
export const BACKGROUND_VISIBILITY_SCRIPT =
  "Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });" +
  "Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });" +
  "Object.defineProperty(document, 'webkitHidden', { configurable: true, get: () => false });" +
  "Object.defineProperty(document, 'webkitVisibilityState', { configurable: true, get: () => 'visible' });"

async function enableBackgroundFocusEmulation(page) {
  if (typeof page?.createCDPSession !== 'function') return
  let pageSession
  try {
    pageSession = await page.createCDPSession()
    // Minimized tabs report hidden/unfocused by default, which can stall BOSS infinite scroll.
    // Focus emulation keeps visibility/focus true inside the page without activating the OS window.
    await pageSession.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
    await pageSession.send('Page.addScriptToEvaluateOnNewDocument', { source: BACKGROUND_VISIBILITY_SCRIPT }).catch(() => {})
  } catch {
    // Older/custom Chromium builds without these CDP domains still fall back to DOM input helpers.
  } finally {
    await pageSession?.detach?.().catch(() => {})
  }
}

// Keep a normal, headed Chrome session. Create its first window inactive and minimized,
// rather than showing a default window first and trying to hide it afterwards.
export async function launchTaskBrowser(puppeteer, { background = true } = {}) {
  const browser = await puppeteer.launch({
    headless: false,
    // Owned tasks do not reconnect by debugger URL. Pipes avoid depending on
    // Chrome printing a WebSocket endpoint during background startup.
    pipe: true,
    handleSIGTERM: false,
    handleSIGINT: false,
    handleSIGHUP: false,
    ignoreHTTPSErrors: true,
    defaultViewport: viewport,
    ...(background ? { waitForInitialPage: false, args: ['--no-startup-window'] } : {}),
  }).catch(cause => { throw browserLaunchError(cause) })
  let session
  try {
    if (!background) {
      const page = (await browser.pages())[0] || await browser.newPage()
      return { browser, page }
    }
    session = await browser.target().createCDPSession()
    const bootstrapUrl = 'about:blank#ggr-' + randomUUID()
    const { targetId } = await session.send('Target.createTarget', {
      url: bootstrapUrl, newWindow: true, background: true, windowState: 'minimized',
    })
    const target = await browser.waitForTarget(target => target.url() === bootstrapUrl)
    const page = await target.page()
    if (!page) throw new Error('Browser did not create the task page')
    const { windowId, bounds } = await session.send('Browser.getWindowForTarget', { targetId })
    // Older Chrome versions may ignore createTarget.windowState. Never activate the target.
    if (bounds.windowState !== 'minimized')
      await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } })
    const state = await session.send('Browser.getWindowBounds', { windowId })
    if (state.bounds.windowState !== 'minimized') throw new Error('Browser did not minimize the task window')
    await enableBackgroundFocusEmulation(page)
    useBackgroundTaskInput(page)
    return { browser, page }
  } catch (cause) {
    await closeOwnedBrowser(browser)
    if (!background) throw browserLaunchError(cause)
    throw Object.assign(new Error(BACKGROUND_WINDOW_ERROR, { cause }), {
      detail: '无法确认BOSS浏览器已在后台最小化，任务已暂停；请检查或更新浏览器后恢复。不会改成前台运行。',
    })
  } finally {
    await session?.detach().catch(() => {})
  }
}

// Only used when BOSS needs a person to complete a security check.
export async function showTaskBrowser(page) {
  const session = await page.createCDPSession()
  try {
    const { windowId } = await session.send('Browser.getWindowForTarget')
    await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } })
    await page.bringToFront()
  } finally {
    await session.detach().catch(() => {})
  }
}
