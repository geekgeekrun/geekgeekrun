import { app, BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { registerResumeEditorIpc } from './ipc'
import { blockParentForModalChild } from '../modal-child/block-parent'

export let resumeEditorWindow: BrowserWindow | null = null

export interface ResumeEditorWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
}

/**
 * 创建简历编辑器窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是简历维护的唯一入口：
 * - **随主窗口打开**：由 `ipc/index.ts` 的 `resume-edit` handler 调用，
 *   外层 Promise 在窗口关闭（含未保存守卫确认后）时 resolve。
 * - **独立模式**：由 `main/index.ts` 的 `--mode=resumeEditor` 分支调用，
 *   关闭后进程自动退出。
 */
export function createResumeEditorWindow(opt?: ResumeEditorWindowOptions): BrowserWindow {
  const opts: ResumeEditorWindowOptions = opt ?? {}

  // Singleton focus logic
  if (resumeEditorWindow) {
    resumeEditorWindow.show()
    resumeEditorWindow.focus()
    return resumeEditorWindow
  }

  const windowOptions: ResumeEditorWindowOptions = { ...opts }
  const parentWindow = windowOptions.parent instanceof BrowserWindow ? windowOptions.parent : null
  // macOS 上 modal 子窗口是附着在父窗口上的 sheet，没有自己的标题栏；
  // 改用非 modal 子窗口 + 通用父窗口遮罩模拟模态，保留原生标题栏与关闭按钮。
  // Windows/Linux 继续用原生 modal。
  const simulateModal =
    Boolean(parentWindow && windowOptions.modal) && process.platform === 'darwin'
  if (simulateModal) {
    windowOptions.modal = false
  }

  resumeEditorWindow = new BrowserWindow({
    width: 1100,
    height: 780,
    minWidth: 960,
    minHeight: 640,
    title: '简历维护',
    resizable: true,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...windowOptions
  })
  trackWindowLifecycle(resumeEditorWindow, 'resume-editor')

  const unblockParent =
    simulateModal && parentWindow
      ? blockParentForModalChild(parentWindow, resumeEditorWindow)
      : null

  resumeEditorWindow.on('ready-to-show', () => {
    resumeEditorWindow!.show()
  })

  // Load URL: dev vs prod
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    resumeEditorWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/resumeEditor')
  } else {
    resumeEditorWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/resumeEditor'
    )
  }

  // Register IPC (幂等)
  const unregisterIpc = registerResumeEditorIpc(resumeEditorWindow)

  resumeEditorWindow.once('closed', () => {
    unblockParent?.()
    unregisterIpc()
    resumeEditorWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return resumeEditorWindow!
}
