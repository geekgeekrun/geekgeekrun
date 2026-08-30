import { BrowserWindow, ipcMain } from 'electron'
import type { MessageBoxParams } from './window'

const getParamsChannel = 'messagebox:get-params'
const closeChannel = 'messagebox:close'

/**
 * 幂等注册 messageBox 窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的 handler / listener。
 *
 * 注意：`handleOnce` 在首次调用后会自动销毁 handler，因此 unregister 里
 * 不必显式 removeHandler；但 close 的 listener 需要 off 掉。
 */
export function registerMessageBoxIpc(
  win: BrowserWindow,
  params: MessageBoxParams
): () => void {
  const onGetParams = () => params
  const onClose = () => win.close()

  // 幂等：先移除旧的（handleOnce 虽然会自动销毁，但重复注册前先清掉更安全）
  ipcMain.removeHandler(getParamsChannel)
  ipcMain.removeAllListeners(closeChannel)

  ipcMain.handleOnce(getParamsChannel, onGetParams)
  ipcMain.on(closeChannel, onClose)

  return function unregister() {
    // handleOnce 已在首次调用后自动销毁，但防御性清理
    ipcMain.removeHandler(getParamsChannel)
    ipcMain.off(closeChannel, onClose)
  }
}
