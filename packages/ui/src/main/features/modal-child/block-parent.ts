import { BrowserWindow } from 'electron'

const PARENT_INPUT_BLOCKED_CHANNEL = 'modal-child:parent-input-blocked'

let activeChildWindow: BrowserWindow | null = null

/** 聚焦当前打开的模态子窗口；没有打开时返回 false。 */
export function focusActiveModalChildWindow(): boolean {
  if (!activeChildWindow || activeChildWindow.isDestroyed()) return false
  activeChildWindow.show()
  activeChildWindow.focus()
  return true
}

/**
 * macOS 非 modal 子窗口需要模拟模态。
 *
 * 父窗口保持接收鼠标事件，但不进入可聚焦状态；父窗口渲染层会铺一层透明遮罩，
 * 点击遮罩时调用 `focusActiveModalChildWindow()` 把焦点交还子窗口。
 * 不能用 `setIgnoreMouseEvents(true)`（点击会穿透到父窗口后方），也不能用
 * `setEnabled(false)`（macOS 会附加 alpha=0.5 的假 sheet，整组窗口变半透明）。
 *
 * 返回清理函数：关闭子窗口时必须调用，恢复父窗口可聚焦性并移除遮罩。
 */
export function blockParentForModalChild(parent: BrowserWindow, child: BrowserWindow): () => void {
  activeChildWindow = child
  const parentWasFocusable = parent.isFocusable()
  parent.setFocusable(false)

  let blocked = true
  const notify = (value: boolean) => {
    blocked = value
    if (parent.isDestroyed() || parent.webContents.isDestroyed()) return
    parent.webContents.send(PARENT_INPUT_BLOCKED_CHANNEL, value)
  }
  if (parent.webContents.isLoading()) {
    parent.webContents.once('did-finish-load', () => notify(blocked))
  } else {
    notify(true)
  }

  const onParentFocus = () => {
    if (!child.isDestroyed()) child.focus()
  }
  parent.on('focus', onParentFocus)

  return () => {
    parent.off('focus', onParentFocus)
    if (!parent.isDestroyed()) {
      if (parentWasFocusable) parent.setFocusable(true)
      notify(false)
    }
    if (activeChildWindow === child) activeChildWindow = null
  }
}
