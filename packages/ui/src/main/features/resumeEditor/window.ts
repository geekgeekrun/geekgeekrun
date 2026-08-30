import { app, BrowserWindow } from 'electron'
import path from 'path'
import { registerResumeEditorIpc } from './ipc'

export let resumeEditorWindow: BrowserWindow | null = null

export interface ResumeEditorWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
  /** 非独立模式回调：用户点击"保存"时触发（通常用于 resolve 外层 Promise） */
  onSaved?: () => void
}

/**
 * 创建简历编辑器窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是简历助手的唯一入口：
 * - **随主窗口打开**：由 `ipc/index.ts` 的 `resume-edit` handler 调用，
 *   通过 `onSaved` 回调回传保存结果。
 * - **独立模式**：由 `main/index.ts` 的 `--mode=resumeEditor` 分支调用，
 *   关闭后进程自动退出。
 */
export function createResumeEditorWindow(opt?: ResumeEditorWindowOptions): BrowserWindow {
  const opts: ResumeEditorWindowOptions = opt ?? {}

  // Singleton focus logic
  if (resumeEditorWindow) {
    resumeEditorWindow.show()
    return resumeEditorWindow
  }

  resumeEditorWindow = new BrowserWindow({
    width: 960,
    height: 720,
    resizable: true,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../../preload/index.js'),
      sandbox: false
    },
    ...opts
  })

  resumeEditorWindow.on('ready-to-show', () => {
    resumeEditorWindow!.show()
  })

  // Load URL: dev vs prod
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    resumeEditorWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/resumeEditor')
  } else {
    resumeEditorWindow.loadURL(
      'file://' + path.join(__dirname, '../../renderer/index.html') + '#/resumeEditor'
    )
  }

  // Register IPC (幂等)
  const unregisterIpc = registerResumeEditorIpc(resumeEditorWindow, { onSaved: opts.onSaved })

  resumeEditorWindow.once('closed', () => {
    unregisterIpc()
    resumeEditorWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return resumeEditorWindow!
}
