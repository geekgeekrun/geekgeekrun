import { BrowserWindow, ipcMain } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { blockParentForModalChild } from '../modal-child/block-parent'
import gtag from '../../utils/gtag'
import { isFirstLaunchNoticeApproveFlagExist } from '../first-launch-flag'
import { hasValidBossCookie } from './state'
import {
  OOBE_BOOT_SCREEN,
  normalizeOobeScreenSnapshot,
  type OobeScreenSnapshot
} from '../../../common/oobe-analytics'

export type OobeWindowResult = { completed: boolean }

export type OobeWindowOpenSource = 'startup' | 'restart'

let activeWindow: BrowserWindow | null = null
let activePromise: Promise<OobeWindowResult> | null = null
let lastScreenSnapshot: OobeScreenSnapshot = { ...OOBE_BOOT_SCREEN }

/** 供 oobe:exit-app 在进程退出前读取当前屏幕快照（来源 = cancel_button）。 */
export function getOobeLastScreenSnapshot(): OobeScreenSnapshot {
  return { ...lastScreenSnapshot }
}

const COMPLETE_CHANNEL = 'oobe:window-complete'
const CLOSE_CHANNEL = 'oobe:window-close'
/** 渲染层把「欢迎页需要关闭确认」的开关同步给主进程。 */
const SET_CLOSE_GUARD_CHANNEL = 'oobe:set-close-guard'
/** 渲染层同步当前屏幕/子视图快照，供主进程在点窗口关闭按钮时记录所在步骤。 */
const SET_CURRENT_SCREEN_CHANNEL = 'oobe:set-current-screen'
/** 用户点系统关闭按钮时，主进程请渲染层弹确认框。 */
const CLOSE_REQUESTED_CHANNEL = 'oobe:close-requested'
/** 向导完成并关闭后通知 parent 窗口刷新配置。 */
const COMPLETED_CHANNEL = 'oobe:completed'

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
  modal = true,
  source = 'restart'
}: {
  parent?: BrowserWindow
  modal?: boolean
  source?: OobeWindowOpenSource
} = {}): Promise<OobeWindowResult> {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.show()
    activeWindow.focus()
    return activePromise ?? Promise.resolve({ completed: false })
  }

  const nativeModal = Boolean(parent) && modal && process.platform !== 'darwin'

  const win = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1100,
    minHeight: 640,
    resizable: true,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    title: '配置向导',
    ...(parent ? { parent, modal: nativeModal } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  trackWindowLifecycle(win, 'oobe')

  // macOS 非 modal 子窗口不会自动锁住父窗口；用通用遮罩模块模拟模态，
  // 关闭时由 unblockParent 恢复父窗口并移除遮罩。
  const unblockParent = parent && !nativeModal ? blockParentForModalChild(parent, win) : null

  activeWindow = win
  lastScreenSnapshot = { ...OOBE_BOOT_SCREEN }
  let completed = false
  /** 埋点口径：完成/跳过都算正常结束；不能复用 completed，后者决定是否通知父窗口刷新。 */
  let analyticsCompleted = false
  /** 欢迎页需要确认；离开欢迎页后由渲染层关闭该开关。 */
  let closeGuard = false
  /** 向导完成、跳过或渲染层主动关闭时放行，不触发确认。 */
  let allowClose = false

  gtag('oobe_wizard_opened', {
    source,
    has_agreed_agreement: isFirstLaunchNoticeApproveFlagExist(),
    has_valid_boss_cookie: hasValidBossCookie()
  })

  const onComplete = (event: Electron.IpcMainEvent) => {
    if (event.sender !== win.webContents) return
    completed = true
    analyticsCompleted = true
    allowClose = true
    win.close()
  }
  ipcMain.on(COMPLETE_CHANNEL, onComplete)
  const onClose = (event: Electron.IpcMainEvent, payload?: { completed?: boolean }) => {
    if (event.sender !== win.webContents) return
    if (payload?.completed === true) analyticsCompleted = true
    allowClose = true
    win.close()
  }
  ipcMain.on(CLOSE_CHANNEL, onClose)
  const onSetCloseGuard = (event: Electron.IpcMainEvent, active: unknown) => {
    if (event.sender !== win.webContents) return
    closeGuard = active === true
  }
  ipcMain.on(SET_CLOSE_GUARD_CHANNEL, onSetCloseGuard)
  const onSetCurrentScreen = (event: Electron.IpcMainEvent, snapshot: unknown) => {
    if (event.sender !== win.webContents) return
    lastScreenSnapshot = normalizeOobeScreenSnapshot(snapshot)
  }
  ipcMain.on(SET_CURRENT_SCREEN_CHANNEL, onSetCurrentScreen)

  win.on('close', (event) => {
    // 用户点窗口右上角关闭按钮：在放行/拦截之前记录来源与当前步骤。
    // 程序化关闭（完成、跳过确认后 closeWizard）allowClose 为 true，不重复上报。
    if (!allowClose) {
      gtag('oobe_close_clicked', {
        source: 'window_close',
        ...lastScreenSnapshot
      })
    }
    if (allowClose || !closeGuard) return
    event.preventDefault()
    win.webContents.send(CLOSE_REQUESTED_CHANNEL)
  })

  activePromise = new Promise<OobeWindowResult>((resolve) => {
    win.once('closed', () => {
      ipcMain.off(COMPLETE_CHANNEL, onComplete)
      ipcMain.off(CLOSE_CHANNEL, onClose)
      ipcMain.off(SET_CLOSE_GUARD_CHANNEL, onSetCloseGuard)
      ipcMain.off(SET_CURRENT_SCREEN_CHANNEL, onSetCurrentScreen)
      gtag('oobe_window_closed', { completed: analyticsCompleted })
      unblockParent?.()
      if (completed && parent && !parent.isDestroyed() && !parent.webContents.isDestroyed()) {
        parent.webContents.send(COMPLETED_CHANNEL)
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
