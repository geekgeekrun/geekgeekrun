import { BrowserWindow, ipcMain } from 'electron'
import path from 'path'

export type OobeWindowResult = { completed: boolean }

let activeWindow: BrowserWindow | null = null
let activePromise: Promise<OobeWindowResult> | null = null

const COMPLETE_CHANNEL = 'oobe:window-complete'
const CLOSE_CHANNEL = 'oobe:window-close'
const PARENT_INPUT_BLOCKED_CHANNEL = 'oobe:parent-input-blocked'

/** 聚焦当前向导窗口；没有打开时返回 false。 */
export function focusActiveOobeWindow(): boolean {
  if (!activeWindow || activeWindow.isDestroyed()) return false
  activeWindow.show()
  activeWindow.focus()
  return true
}

/**
 * 配置向导窗口：独立 BrowserWindow，通常以主窗口为 parent。
 *
 * macOS 上 `modal: true` 的子窗口会以 sheet 形式附着在父窗口标题栏下方，
 * 没有自己的标题栏；因此在 macOS 上使用非 modal 子窗口，保留独立标题栏。
 *
 * 不能对父窗口调用 `setEnabled(false)`：Electron 在 macOS 上会用一张
 * `alpha=0.5` 的假 sheet 来模拟禁用，整组窗口会变成半透明的「鬼影」。
 * 父窗口通过不可聚焦暂时阻止获得焦点，并通知渲染层铺一层点击遮罩：点父窗口
 * 只会把焦点交还向导，不会把点击穿透到后面的窗口。不能用
 * `setIgnoreMouseEvents(true)`——它会让点击直接穿透到父窗口后方。
 *
 * 完成时渲染层发送 `oobe:window-complete`，窗口自行关闭；用户直接关窗则
 * resolve `{ completed: false }`。两种情况都只有一个 Promise，重复调用会复用并聚焦。
 */
export function openOobeWindow({
  parent,
  modal = true
}: {
  parent?: BrowserWindow
  modal?: boolean
} = {}): Promise<OobeWindowResult> {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.show()
    activeWindow.focus()
    return activePromise ?? Promise.resolve({ completed: false })
  }

  const nativeModal = Boolean(parent) && modal && process.platform !== 'darwin'
  const parentWasFocusable = parent ? parent.isFocusable() : false

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1100,
    minHeight: 640,
    resizable: true,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    title: '配置向导',
    ...(parent ? { parent, modal: nativeModal } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  // macOS 非 modal 子窗口不会自动锁住父窗口。父窗口保持接收鼠标事件，
  // 但不进入可聚焦状态；渲染层会铺一层透明遮罩，把点击转成「聚焦向导」。
  // 不要用 setEnabled(false)（会附加 alpha=0.5 的 sheet），也不要用
  // setIgnoreMouseEvents(true)（点击会穿透到父窗口后方的窗口）。
  let parentInputBlocked = Boolean(parent) && !nativeModal
  const sendParentInputBlocked = (blocked: boolean) => {
    if (!parent || parent.isDestroyed() || parent.webContents.isDestroyed()) return
    parent.webContents.send(PARENT_INPUT_BLOCKED_CHANNEL, blocked)
  }
  if (parent && !nativeModal) {
    parent.setFocusable(false)
    if (parent.webContents.isLoading()) {
      parent.webContents.once('did-finish-load', () => sendParentInputBlocked(parentInputBlocked))
    } else {
      sendParentInputBlocked(true)
    }
  }

  const onParentFocus = () => {
    if (!win.isDestroyed()) win.focus()
  }
  if (parent && !nativeModal) {
    parent.on('focus', onParentFocus)
  }

  activeWindow = win
  let completed = false

  const onComplete = (event: Electron.IpcMainEvent) => {
    if (event.sender !== win.webContents) return
    completed = true
    win.close()
  }
  ipcMain.on(COMPLETE_CHANNEL, onComplete)
  const onClose = (event: Electron.IpcMainEvent) => {
    if (event.sender !== win.webContents) return
    win.close()
  }
  ipcMain.on(CLOSE_CHANNEL, onClose)

  activePromise = new Promise<OobeWindowResult>((resolve) => {
    win.once('closed', () => {
      ipcMain.off(COMPLETE_CHANNEL, onComplete)
      ipcMain.off(CLOSE_CHANNEL, onClose)
      if (parent && !parent.isDestroyed()) {
        parent.off('focus', onParentFocus)
        if (parentWasFocusable) parent.setFocusable(true)
        parentInputBlocked = false
        sendParentInputBlocked(false)
      }
      activeWindow = null
      activePromise = null
      resolve({ completed })
    })
  })

  win.on('ready-to-show', () => {
    win.show()
    win.focus()
  })

  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/oobe')
  } else {
    win.loadURL('file://' + path.join(__dirname, '../renderer/index.html') + '#/oobe')
  }

  return activePromise
}
