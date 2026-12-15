import { BrowserWindow } from 'electron'
import { isZhijueNavigation, ZHIJUE_AI_URL } from '../../common/zhijue-origin.mjs'

// This session belongs to the official web app, not the desktop app's BOSS cookies.
// Users authenticate with their existing BOSS account through the official page.
const webPreferences: Electron.WebPreferences = {
  partition: 'persist:zhijue-ai',
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  webviewTag: false
}

let zhijueWindow: BrowserWindow | null = null

function protectWindow(win: BrowserWindow) {
  const contents = win.webContents
  const blockUnknownNavigation = (event: Electron.Event, url: string) => {
    if (!isZhijueNavigation(url)) event.preventDefault()
  }
  contents.on('will-navigate', blockUnknownNavigation)
  contents.on('will-redirect', blockUnknownNavigation)
  contents.setWindowOpenHandler(({ url }) => {
    if (!isZhijueNavigation(url)) return { action: 'deny' }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 1000,
        height: 720,
        autoHideMenuBar: true,
        webPreferences: { ...webPreferences }
      }
    }
  })
  contents.on('did-create-window', child => protectWindow(child))
}

export async function openZhijueAiWindow(): Promise<void> {
  if (zhijueWindow && !zhijueWindow.isDestroyed()) {
    if (zhijueWindow.isMinimized()) zhijueWindow.restore()
    zhijueWindow.show()
    zhijueWindow.focus()
    return
  }

  const win = new BrowserWindow({
    title: '职决 AI',
    width: 1180,
    height: 780,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { ...webPreferences }
  })
  zhijueWindow = win
  win.once('closed', () => {
    if (zhijueWindow === win) zhijueWindow = null
  })
  const ses = win.webContents.session
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  ses.setPermissionCheckHandler(() => false)
  protectWindow(win)

  try {
    await win.loadURL(ZHIJUE_AI_URL)
    if (!win.isDestroyed()) win.show()
  } catch (error) {
    if (!win.isDestroyed()) win.close()
    throw new Error('职决 AI 无法打开，请检查网络后重试。', { cause: error })
  }
}
