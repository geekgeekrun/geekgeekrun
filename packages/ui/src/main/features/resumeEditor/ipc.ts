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

async function readSavedResumeContent() {
  const res = (await readConfigFile('resumes.json'))?.[0]
  return res?.content ?? null
}

/**
 * 幂等注册「读取简历内容」通道。
 *
 * 它**不依附简历编辑器窗口**：设置窗口的「已读不回」页在挂载时就要读简历，
 * 那时编辑器窗口可能从未创建过。此前该通道只在 `registerResumeEditorIpc` 里
 * 注册、又在窗口 `closed` 时摘除，于是该页首次进入必然抛出
 * `No handler registered for 'fetch-resume-content'`。
 *
 * - 设置窗口：由 `OPEN_SETTING_WINDOW` 的 `initIpc()` 在启动阶段调用一次；
 * - 独立模式（`--mode=resumeEditor`）：没有 `initIpc()`，由
 *   `registerResumeEditorIpc` 顺带调用，供编辑器自己的渲染进程读取。
 */
export function registerResumeEditorFetchIpc() {
  ipcMain.removeHandler(fetchChannel)
  ipcMain.handle(fetchChannel, readSavedResumeContent)
}

/**
 * 幂等注册简历编辑器窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的与窗口绑定的 handler / listener。
 * `fetch-resume-content` 是进程级通道，窗口关闭时**不摘除**。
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

  // 独立模式下没有 initIpc()，编辑器渲染进程 onMounted 就要读简历，这里幂等补注册。
  registerResumeEditorFetchIpc()

  // 幂等：先移除旧的
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)

  ipcMain.handle(saveChannel, onSave)
  ipcMain.on(closeChannel, onClose)

  return function unregister() {
    ipcMain.removeHandler(saveChannel)
    ipcMain.off(closeChannel, onClose)
  }
}

/**
 * 便捷：移除窗口绑定的 save-resume-content / close-resume-editor 通道。
 *
 * `fetch-resume-content` 是进程级通道（见 `registerResumeEditorFetchIpc`），不在此列。
 */
export function unregisterResumeEditorIpc() {
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
}
