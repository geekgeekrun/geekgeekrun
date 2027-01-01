import { BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { registerBrowserAssistantIpc } from './ipc'

export let browserAssistantWindow: BrowserWindow | null = null

export interface BrowserAssistantWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `process.exit()` */
  standalone?: boolean
}

/**
 * 创建浏览器助手窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是浏览器助手的唯一入口：
 * - **随主窗口打开**：由 `features/config-with-browser-assistant.ts` 调用
 * - **独立模式**：由 `main/index.ts` 的 `--mode=browserAssistant` 分支调用，
 *   关闭后根据用户是否保存决定 `process.exit(0 | 1)`。
 */
export function createBrowserAssistantWindow(
  opt?: BrowserAssistantWindowOptions,
  { autoFind }: { autoFind?: boolean } = {}
): BrowserWindow {
  const opts: BrowserAssistantWindowOptions = opt ?? {}

  // Singleton close logic
  if (browserAssistantWindow) {
    browserAssistantWindow.close()
  }

  browserAssistantWindow = new BrowserWindow({
    width: 800,
    minWidth: 800,
    height: 400,
    resizable: true,
    frame: true,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })
  trackWindowLifecycle(browserAssistantWindow, 'browser-assistant')

  browserAssistantWindow!.setAlwaysOnTop(true, 'normal')
  browserAssistantWindow!.focus()
  browserAssistantWindow!.setAlwaysOnTop(false)
  browserAssistantWindow.on('ready-to-show', () => {
    browserAssistantWindow!.show()
  })

  // Load URL: dev vs prod，根据 autoFind 选择路由
  let routePath = '#/browserAssistant'
  if (autoFind) {
    routePath = '#/browserAutoFind'
  }
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    browserAssistantWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + routePath)
  } else {
    browserAssistantWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + routePath
    )
  }

  // Register IPC（幂等）
  const { unregister, getSaved } = registerBrowserAssistantIpc(browserAssistantWindow, {
    standalone: opts.standalone
  })

  browserAssistantWindow!.once('closed', () => {
    unregister()
    browserAssistantWindow = null
    if (opts.standalone) {
      process.exit(getSaved() ? 0 : 1)
    }
  })

  return browserAssistantWindow!
}
