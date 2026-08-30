import { app, BrowserWindow } from 'electron'
import path from 'path'
import { registerMessageBoxIpc } from './ipc'

export interface MessageBoxParams {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  message: string
  detail?: string
  buttons?: string[]
}

export let messageBoxWindow: BrowserWindow | null = null

/**
 * 创建一个 messageBox 窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 这是 P5 standalone-assistant-modes 的最小可验证块：worker 侧原本直接
 * `dialog.showMessageBox()` 的地方，将改为让守护进程派生一个独立的 UI 进程
 * （`--mode=messageBox`），由本窗口工厂负责创建窗口。
 *
 * 参数通过 IPC handler 传递，避免临时文件：renderer mount 后调
 * `window.api.getMessageBoxParams()` 即可拿到。
 */
export function createMessageBoxWindow(params: MessageBoxParams): BrowserWindow {
  // Singleton focus logic
  if (messageBoxWindow) {
    messageBoxWindow.focus()
    return messageBoxWindow
  }

  messageBoxWindow = new BrowserWindow({
    width: 480,
    height: params.detail ? 260 : 180,
    resizable: false,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, '../../preload/index.js'),
      sandbox: false
    }
  })

  // Register IPC (幂等)
  const unregisterIpc = registerMessageBoxIpc(messageBoxWindow, params)

  messageBoxWindow.on('ready-to-show', () => {
    messageBoxWindow!.show()
  })

  // 开发用 ELECRON_RENDERER_URL，生产用 file:// + hash
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    messageBoxWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/messageBox')
  } else {
    messageBoxWindow.loadURL(
      'file://' + path.join(__dirname, '../../renderer/index.html') + '#/messageBox'
    )
  }

  messageBoxWindow.once('closed', () => {
    unregisterIpc()
    messageBoxWindow = null
    // 独立进程：窗口关了就该退出
    app.quit()
  })

  return messageBoxWindow
}
