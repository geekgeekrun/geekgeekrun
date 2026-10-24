import { app, BrowserWindow, ipcMain } from 'electron'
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
  /**
   * 按钮下标 → **进程退出码**。
   *
   * 调用方（worker）只能拿到子进程的 exitCode，拿不到「点了哪个按钮」；
   * 所以把下标直接当退出码用：0 = 第一个按钮（默认/继续），1 = 第二个（中止）。
   * 之前这里只 `win.close()`，按钮选了什么被整个丢掉——征询类弹窗因此只能「弹了但没法答」。
   */
  const onClose = (_event: unknown, index: unknown) => {
    // 窗口已经没了（例如同时点了两次）就别再决定退出码——以第一次为准
    if (win.isDestroyed()) {
      return
    }
    const code = Number.isInteger(index) ? (index as number) : 0
    app.exit(code)
  }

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
