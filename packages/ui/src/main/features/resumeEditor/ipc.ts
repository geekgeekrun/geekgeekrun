import { app, BrowserWindow, ipcMain } from 'electron'
import {
  deleteResume,
  readEnabledResumes,
  readFirstResume,
  readResumeFileSafe,
  renameResume,
  ResumeFileCorruptError,
  saveAll,
  saveEntry,
  setResumeEnabled
} from './library'
import { hasValidEnabledResume, type ResumeEntry } from '../../../common/utils/resume'
import { registerResumeFieldEditIpc } from './field-edit/ipc'
import { registerResumeImportIpc } from './import/ipc'

const fetchChannel = 'fetch-resume-content'
const enabledSummaryChannel = 'resume-library:enabled-summary'
const listChannel = 'resume-library:list'
const saveEntryChannel = 'resume-library:save-entry'
const saveAllChannel = 'resume-library:save-all'
const deleteChannel = 'resume-library:delete'
const renameChannel = 'resume-library:rename'
const setEnabledChannel = 'resume-library:set-enabled'
export const resumeLibraryUpdatedChannel = 'resume-library:updated'
const requestCloseChannel = 'resume-editor:request-close'
const confirmCloseChannel = 'resume-editor:confirm-close'
const cancelCloseChannel = 'resume-editor:cancel-close'
const legacyCloseChannel = 'close-resume-editor'

let appQuitting = false
app.on('before-quit', () => {
  appQuitting = true
})

function readFirstResumeOrNull(): ResumeEntry | null {
  try {
    return readFirstResume()
  } catch (err) {
    if (err instanceof ResumeFileCorruptError) {
      console.warn(`[resume] ${err.message}（原文件已保留）`)
      return null
    }
    throw err
  }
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
 *
 * `fetch-resume-content` 保持旧契约（返回首份简历的 content）。
 */
export function registerResumeEditorFetchIpc() {
  ipcMain.removeHandler(fetchChannel)
  ipcMain.handle(fetchChannel, () => readFirstResumeOrNull()?.content ?? null)
  ipcMain.removeHandler(enabledSummaryChannel)
  ipcMain.handle(enabledSummaryChannel, () => {
    let entries: ResumeEntry[] = []
    try {
      entries = readEnabledResumes()
    } catch (err) {
      if (!(err instanceof ResumeFileCorruptError)) throw err
      console.warn(`[resume] ${err.message}（原文件已保留）`)
    }
    const preferred = entries[0]
    return {
      count: entries.length,
      aliases: entries.map((entry) => entry.alias),
      hasValid: hasValidEnabledResume(entries),
      expectJob: preferred?.content?.expectJob ?? ''
    }
  })
}

/**
 * 幂等注册简历维护窗口所需的 IPC。
 *
 * 窗口关闭由主进程拦截：有未保存草稿时，渲染层决定「放弃 / 跳转 / 保存所有」，
 * 确认后才真正 `close()`。渲染进程已销毁或应用正在退出时直接放行，避免卡死。
 */
export function registerResumeEditorIpc(win: BrowserWindow): () => void {
  let allowClose = false

  const onWindowClose = (event: Electron.Event) => {
    if (allowClose || appQuitting || win.webContents.isDestroyed()) return
    event.preventDefault()
    win.webContents.send(requestCloseChannel)
  }

  const onLegacyClose = () => win.close()

  const handle = <T>(channel: string, fn: (event: Electron.IpcMainInvokeEvent, ...args: unknown[]) => T | Promise<T>) => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, fn)
  }

  // 简历库写入成功后广播：设置主窗里的 AI 匹配/已读不回摘要据此刷新
  const notifyResumeLibraryUpdated = () => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(resumeLibraryUpdatedChannel)
    }
  }

  win.on('close', onWindowClose)
  ipcMain.removeAllListeners(legacyCloseChannel)
  ipcMain.on(legacyCloseChannel, onLegacyClose)

  // 独立模式下没有 initIpc()，编辑器渲染进程挂载时就要读简历，这里幂等补注册。
  registerResumeEditorFetchIpc()

  handle(listChannel, () => readResumeFileSafe())
  handle(saveEntryChannel, async (_event, entry) => {
    const list = await saveEntry(entry as ResumeEntry)
    notifyResumeLibraryUpdated()
    return list
  })
  handle(saveAllChannel, async (_event, entries) => {
    const list = await saveAll(entries as ResumeEntry[])
    notifyResumeLibraryUpdated()
    return list
  })
  handle(deleteChannel, async (_event, id) => {
    const list = await deleteResume(id as string)
    notifyResumeLibraryUpdated()
    return list
  })
  handle(renameChannel, async (_event, payload) => {
    const { id, alias } = (payload ?? {}) as { id?: unknown; alias?: unknown }
    const list = await renameResume(String(id ?? ''), String(alias ?? ''))
    notifyResumeLibraryUpdated()
    return list
  })
  handle(setEnabledChannel, async (_event, payload) => {
    const { id, enabled } = (payload ?? {}) as { id?: unknown; enabled?: unknown }
    const list = await setResumeEnabled(String(id ?? ''), enabled === true)
    notifyResumeLibraryUpdated()
    return list
  })
  handle(confirmCloseChannel, () => {
    allowClose = true
    win.close()
  })
  handle(cancelCloseChannel, () => undefined)

  const unregisterFieldEdit = registerResumeFieldEditIpc()
  const unregisterImport = registerResumeImportIpc()

  return function unregister() {
    win.off('close', onWindowClose)
    unregisterFieldEdit()
    unregisterImport()
    ipcMain.removeHandler(listChannel)
    ipcMain.removeHandler(saveEntryChannel)
    ipcMain.removeHandler(saveAllChannel)
    ipcMain.removeHandler(deleteChannel)
    ipcMain.removeHandler(renameChannel)
    ipcMain.removeHandler(setEnabledChannel)
    ipcMain.removeHandler(confirmCloseChannel)
    ipcMain.removeHandler(cancelCloseChannel)
    ipcMain.removeAllListeners(legacyCloseChannel)
    // fetch / enabled-summary 是进程级通道，不随窗口摘除
  }
}

/** 仓库里已没有调用方；保留导出以免外部脚本/旧测试引用时炸掉 */
export function unregisterResumeEditorIpc() {
  // 窗口级通道随 `registerResumeEditorIpc` 返回的 unregister 摘除。
  // 这里保持空实现，避免旧调用点再次移除进程级通道。
}
