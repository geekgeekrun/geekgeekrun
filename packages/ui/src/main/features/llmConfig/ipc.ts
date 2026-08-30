import { BrowserWindow, ipcMain } from 'electron'
import { writeConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'

const saveChannel = 'save-llm-config'
const closeChannel = 'close-llm-config'

export interface LlmConfigIpcDeps {
  /** 非独立模式回调：用户点击"保存"时触发 */
  onSaved?: () => void
}

/**
 * 幂等注册 LLM 配置窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的 handler / listener。
 */
export function registerLlmConfigIpc(
  win: BrowserWindow,
  opts: LlmConfigIpcDeps
): () => void {
  const onSave = async (_: unknown, configToSave: unknown) => {
    await writeConfigFile('llm.json', configToSave)
    opts.onSaved?.()
    win.close()
  }

  const onClose = () => win.close()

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

/** 便捷：直接移除 save-llm-config / close-llm-config 上的全部 handler / listener */
export function unregisterLlmConfigIpc() {
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
}
