import { app, BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { registerLlmConfigIpc } from './ipc'

export let llmConfigWindow: BrowserWindow | null = null

export interface LlmConfigWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
  /** 非独立模式回调：用户点击"保存"时触发（通常用于 resolve 外层 Promise） */
  onSaved?: () => void
}

/**
 * 创建 LLM 配置窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是 LLM 助手的唯一入口：
 * - **随主窗口打开**：由 `ipc/index.ts` 的 `llm-config` handler 调用，
 *   通过 `onSaved` 回调回传保存结果。
 * - **独立模式**：由 `main/index.ts` 的 `--mode=llmConfig` 分支调用，
 *   关闭后进程自动退出。
 */
export function createLlmConfigWindow(opt?: LlmConfigWindowOptions): BrowserWindow {
  const opts: LlmConfigWindowOptions = opt ?? {}

  // Singleton focus logic
  if (llmConfigWindow) {
    llmConfigWindow.show()
    return llmConfigWindow
  }

  llmConfigWindow = new BrowserWindow({
    width: 576,
    height: 410,
    resizable: false,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })
  trackWindowLifecycle(llmConfigWindow, 'llm-config')

  llmConfigWindow.on('ready-to-show', () => {
    llmConfigWindow!.show()
  })

  // Load URL: dev vs prod
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    llmConfigWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/llmConfig')
  } else {
    llmConfigWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/llmConfig'
    )
  }

  // Register IPC (幂等)
  const unregisterIpc = registerLlmConfigIpc(llmConfigWindow, { onSaved: opts.onSaved })

  llmConfigWindow.once('closed', () => {
    unregisterIpc()
    llmConfigWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return llmConfigWindow!
}
