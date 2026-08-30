import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'path'
import {
  readConfigFile,
  writeConfigFile
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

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

  // Create the browser window.
  if (resumeEditorWindow) {
    resumeEditorWindow!.show()
  }
  resumeEditorWindow = new BrowserWindow({
    width: 960,
    height: 720,
    resizable: true,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })

  resumeEditorWindow.on('ready-to-show', () => {
    resumeEditorWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    resumeEditorWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/resumeEditor')
  } else {
    resumeEditorWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/resumeEditor'
    )
  }

  // --- IPC handler 注册（幂等） ---

  // 1. save-resume-content：renderer 保存简历时调用
  const saveChannel = 'save-resume-content'
  ipcMain.removeHandler(saveChannel)
  ipcMain.handle(saveChannel, async (_, resumeContent) => {
    await writeConfigFile('resumes.json', [
      {
        name: '默认简历',
        updateTime: Number(new Date()),
        content: resumeContent
      }
    ])
    opts.onSaved?.()
    resumeEditorWindow?.close()
  })

  // 2. close-resume-editor：renderer 取消时调用
  const closeChannel = 'close-resume-editor'
  ipcMain.removeAllListeners(closeChannel)
  const closeListener = () => resumeEditorWindow?.close()
  ipcMain.on(closeChannel, closeListener)

  // 3. fetch-resume-content：renderer onMounted 时读取已有简历
  const fetchChannel = 'fetch-resume-content'
  ipcMain.removeHandler(fetchChannel)
  ipcMain.handle(fetchChannel, async () => {
    const res = (await readConfigFile('resumes.json'))?.[0]
    return res?.content ?? null
  })

  resumeEditorWindow!.once('closed', () => {
    ipcMain.removeHandler(saveChannel)
    ipcMain.removeAllListeners(closeChannel)
    ipcMain.removeHandler(fetchChannel)
    resumeEditorWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return resumeEditorWindow!
}
