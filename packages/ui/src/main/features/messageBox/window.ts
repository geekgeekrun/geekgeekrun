import { app, BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { registerMessageBoxIpc } from './ipc'

export interface MessageBoxParams {
  type?: 'none' | 'info' | 'warning' | 'error' | 'question'
  message: string
  detail?: string
  buttons?: string[]
  /**
   * 第一个按钮上的倒计时（ms）：到点自动选它，并且**它就是这次退避的等待**。
   *
   * 用途是「浏览器反复启动失败」的征询：用户不操作时默认继续运行，
   * 但要让「什么时候会自动继续」可见，而不是等到窗口自己消失才明白。
   */
  autoSelectMs?: number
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
    // 180 只够「一行消息 + 一个按钮」；征询类弹窗有 2~3 行正文和两个按钮，
    // 撑不下就会出滚动条（实测截图里正文被挤成一列、按钮被拉满高度）。
    height: params.detail ? 300 : 220,
    resizable: false,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    alwaysOnTop: true,
    webPreferences: {
      // 注意是 `../` 而不是 `../../`：electron-vite 把主进程代码全部打进
      // `out/main/`，无论源码原本在 `main/window/` 还是 `main/features/<name>/`，
      // 运行时 __dirname 恒为 `out/main`。preload 在 `out/preload/`、渲染产物在
      // `out/renderer/`，都只需上跳一层。
      // 六个助手窗口此前一律写成 `../../`，多跳一层 → 打包后 loadURL 报
      // ERR_FILE_NOT_FOUND，窗口开出来却是空白。开发态用 ELECTRON_RENDERER_URL，
      // 所以只在打包产物上暴露——而 E2E 恰好从 2026-08-31 起就跑不了。
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  trackWindowLifecycle(messageBoxWindow, 'message-box')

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
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/messageBox'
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
