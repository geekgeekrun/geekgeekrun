import { BrowserWindow, ipcMain } from 'electron'
import { writeConfig } from '../config-store'
import { testLlmConnection } from './test-connection'

const saveChannel = 'save-llm-config'
const closeChannel = 'close-llm-config'
const testChannel = 'llm-config:test'

export interface LlmConfigIpcDeps {
  /** 非独立模式回调：用户点击"保存"时触发 */
  onSaved?: () => void
}

/**
 * 幂等注册 LLM 配置窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的 handler / listener。
 */
export function registerLlmConfigIpc(win: BrowserWindow, opts: LlmConfigIpcDeps): () => void {
  const onSave = async (_: unknown, configToSave: unknown) => {
    await writeConfig('llm.json', configToSave)
    opts.onSaved?.()
    win.close()
  }

  const onClose = () => win.close()
  const onTest = async (_: unknown, config: unknown) => testLlmConnection(config)

  // 幂等：先移除旧的
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
  ipcMain.removeHandler(testChannel)

  ipcMain.handle(saveChannel, onSave)
  ipcMain.on(closeChannel, onClose)
  ipcMain.handle(testChannel, onTest)

  return function unregister() {
    ipcMain.removeHandler(saveChannel)
    ipcMain.off(closeChannel, onClose)
    ipcMain.removeHandler(testChannel)
  }
}

/** 便捷：直接移除 save-llm-config / close-llm-config 上的全部 handler / listener */
export function unregisterLlmConfigIpc() {
  ipcMain.removeHandler(saveChannel)
  ipcMain.removeAllListeners(closeChannel)
  ipcMain.removeHandler(testChannel)
}
