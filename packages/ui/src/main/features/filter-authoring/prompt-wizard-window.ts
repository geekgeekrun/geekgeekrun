import { BrowserWindow, ipcMain } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'node:path'

export interface PromptWizardWindowParams {
  showCompanyDescription: boolean
  initialNotSuitConfig: Record<string, number>
  initialActiveRange: number
}

export type PromptWizardResult = Record<string, unknown> | null

const GET_PARAMS_CHANNEL = 'prompt-wizard:get-params'
const FINISH_CHANNEL = 'prompt-wizard:finish'
const CANCEL_CHANNEL = 'prompt-wizard:cancel'

type WizardSession = {
  window: BrowserWindow
  promise: Promise<PromptWizardResult>
  settle: (value: PromptWizardResult) => void
}

let currentSession: WizardSession | null = null

function loadWizardPage(win: BrowserWindow): void {
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/promptWizard')
    return
  }
  win.loadURL('file://' + path.join(__dirname, '../renderer/index.html') + '#/promptWizard')
}

/**
 * 打开 Prompt 生成向导窗口，窗口生命周期用 Promise 表示：
 * - 向导点「完成」→ resolve(结构化条件)
 * - 点「取消」或直接关窗 → resolve(null)
 *
 * 传入父窗口时以模态方式展示：向导未关闭前主窗口不可操作。
 * 窗口已存在时只聚焦，返回同一个 Promise——避免同时开出两个向导。
 */
export function openPromptWizardWindow(
  params: PromptWizardWindowParams,
  parent: BrowserWindow | null = null
): Promise<PromptWizardResult> {
  if (currentSession && !currentSession.window.isDestroyed()) {
    currentSession.window.focus()
    return currentSession.promise
  }

  let settle!: (value: PromptWizardResult) => void
  const promise = new Promise<PromptWizardResult>((resolve) => {
    settle = resolve
  })

  const win = new BrowserWindow({
    width: 1000,
    // 对话框本身高度固定 640px；高度不可调整
    height: 640,
    useContentSize: true,
    resizable: false,
    // 模态：展示期间主窗口被禁用，必须先完成或取消向导
    parent: parent ?? undefined,
    modal: Boolean(parent),
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    title: 'Prompt 生成向导',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  trackWindowLifecycle(win, 'prompt-wizard')

  const session: WizardSession = { window: win, promise, settle }
  currentSession = session

  const onGetParams = () => ({
    showCompanyDescription: params.showCompanyDescription !== false,
    initialNotSuitConfig: params.initialNotSuitConfig ?? {},
    initialActiveRange: Number(params.initialActiveRange) || 0
  })
  const onFinish = (_event: unknown, conditions: unknown) => {
    finish(conditions && typeof conditions === 'object' ? (conditions as Record<string, unknown>) : null)
    return true
  }
  const onCancel = () => {
    finish(null)
    return true
  }

  function finish(value: PromptWizardResult): void {
    if (currentSession !== session) return
    currentSession = null
    session.settle(value)
    if (!win.isDestroyed()) win.close()
  }

  ipcMain.removeHandler(GET_PARAMS_CHANNEL)
  ipcMain.removeHandler(FINISH_CHANNEL)
  ipcMain.removeHandler(CANCEL_CHANNEL)
  ipcMain.handle(GET_PARAMS_CHANNEL, onGetParams)
  ipcMain.handle(FINISH_CHANNEL, onFinish)
  ipcMain.handle(CANCEL_CHANNEL, onCancel)

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  win.once('closed', () => {
    ipcMain.removeHandler(GET_PARAMS_CHANNEL)
    ipcMain.removeHandler(FINISH_CHANNEL)
    ipcMain.removeHandler(CANCEL_CHANNEL)
    // 用户直接关窗 = 取消
    if (currentSession === session) {
      currentSession = null
      session.settle(null)
    }
  })

  loadWizardPage(win)
  return promise
}
