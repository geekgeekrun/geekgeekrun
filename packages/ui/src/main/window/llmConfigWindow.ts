import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'path'
import { writeConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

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

  // Create the browser window.
  if (llmConfigWindow) {
    llmConfigWindow!.show()
  }
  llmConfigWindow = new BrowserWindow({
    width: 576,
    height: 410,
    resizable: false,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })

  llmConfigWindow.on('ready-to-show', () => {
    llmConfigWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    llmConfigWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/llmConfig')
  } else {
    llmConfigWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/llmConfig'
    )
  }

  // --- IPC handler 注册（幂等） ---

  // 1. save-llm-config：renderer 保存配置时调用
  const saveChannel = 'save-llm-config'
  ipcMain.removeHandler(saveChannel)
  ipcMain.handle(saveChannel, async (_, configToSave) => {
    await writeConfigFile('llm.json', configToSave)
    opts.onSaved?.()
    llmConfigWindow?.close()
  })

  // 2. close-llm-config：renderer 取消时调用
  const closeChannel = 'close-llm-config'
  ipcMain.removeAllListeners(closeChannel)
  const closeListener = () => llmConfigWindow?.close()
  ipcMain.on(closeChannel, closeListener)

  llmConfigWindow!.once('closed', () => {
    // 清理 IPC handler（幂等，即使已在 save 路径上 removeHandler 也不会报错）
    ipcMain.removeHandler(saveChannel)
    ipcMain.off(closeChannel, closeListener)
    llmConfigWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return llmConfigWindow!
}
