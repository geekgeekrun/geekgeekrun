import { BrowserWindow, ipcMain } from 'electron'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { writeConfig } from '../config-store'

const saveChannel = 'save-resume-content'
const closeChannel = 'close-resume-editor'
const fetchChannel = 'fetch-resume-content'

export interface ResumeEditorIpcDeps {
  /** 非独立模式回调：用户点击"保存"时触发 */
  onSaved?: () => void
}

/**
 * 幂等注册简历编辑器窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的 handler / listener。
 */
export function registerResumeEditorIpc(
  win: BrowserWindow,
  opts: ResumeEditorIpcDeps
): () => void {
  const onSave = async (_: unknown, resumeContent: unknown) => {
    await writeConfig('resumes.json', [
      {
        name: '默认简历',
        updateTime: Number(new Date()),
        content: resumeContent
      }
    ])
    opts.onSaved?.()
    win.close()
  }

  const onClose = () => win.close()

  const onFetch = async () => {
    const res = (await readConfigFile('resumes.json'))?.[0]
    return res?.content ?? null
  }

  // 幂等：先移除旧的
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
  ipcMain.removeHandler(fetchChannel)

  ipcMain.handle(saveChannel, onSave)
  ipcMain.on(closeChannel, onClose)
  ipcMain.handle(fetchChannel, onFetch)

  return function unregister() {
    ipcMain.removeHandler(saveChannel)
    ipcMain.off(closeChannel, onClose)
    ipcMain.removeHandler(fetchChannel)
  }
}

/** 便捷：直接移除 save-resume-content / close-resume-editor / fetch-resume-content 上的全部 handler / listener */
export function unregisterResumeEditorIpc() {
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
  ipcMain.removeHandler(fetchChannel)
}
