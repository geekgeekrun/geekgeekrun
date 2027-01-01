import { BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { registerCookieAssistantIpc, type CookieAssistantWindowOptions } from './ipc'

export let cookieAssistantWindow: BrowserWindow | null = null

export type { CookieAssistantWindowOptions }

/**
 * 创建 Cookie 登录助手窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是 Cookie 助手的唯一入口：
 * - **随主窗口打开**：由 `features/login-with-cookie-assistant.ts` 调用
 * - **独立模式**：由 `main/index.ts` 的 `--mode=cookieAssistant` 分支调用，
 *   关闭后根据用户是否保存决定 `process.exit(0 | 1)`。
 */
export function createCookieAssistantWindow(opt?: CookieAssistantWindowOptions): BrowserWindow {
  const opts: CookieAssistantWindowOptions = opt ?? {}
  const { autoLaunch, autoSaveOnCookieCollected, ...windowOpts } = opts

  // Singleton show logic
  if (cookieAssistantWindow) {
    cookieAssistantWindow!.show()
  }
  cookieAssistantWindow = new BrowserWindow({
    width: 960,
    height: 720,
    resizable: true,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...windowOpts
  })
  trackWindowLifecycle(cookieAssistantWindow, 'cookie-assistant')
  cookieAssistantWindow!.setAlwaysOnTop(true, 'normal')
  cookieAssistantWindow!.focus()
  cookieAssistantWindow!.setAlwaysOnTop(false)
  cookieAssistantWindow.on('ready-to-show', () => {
    cookieAssistantWindow!.show()
  })

  // Load URL: dev vs prod
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    cookieAssistantWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/cookieAssistant')
  } else {
    cookieAssistantWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/cookieAssistant'
    )
  }

  // Register IPC（幂等）
  const ipc = registerCookieAssistantIpc(cookieAssistantWindow, {
    standalone: opts.standalone,
    autoLaunch,
    autoSaveOnCookieCollected
  })

  cookieAssistantWindow!.once('closed', () => {
    ipc.killSubprocess()
    ipc.unregister()
    cookieAssistantWindow = null
    if (opts.standalone) {
      process.exit(ipc.getSaved() ? 0 : 1)
    }
  })

  return cookieAssistantWindow!
}
