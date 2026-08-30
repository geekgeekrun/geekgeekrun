import { BrowserWindow, ipcMain } from 'electron'
import path from 'path'
import { getAnyAvailablePuppeteerExecutable } from '../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import {
  getLastUsedAndAvailableBrowser,
  saveLastUsedAndAvailableBrowserInfo
} from '../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { openBrowserDownloadWindow } from '../features/open-browser-download-window'

export let browserAssistantWindow: BrowserWindow | null = null

const registerHandleWithWindow = (
  win: BrowserWindow,
  ...args: Parameters<typeof ipcMain.handle>
) => {
  const [channel, handler] = args
  ipcMain.handle(channel, handler)
  win.once('closed', () => ipcMain.removeHandler(channel))
}

export interface BrowserAssistantWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
}

export function createBrowserAssistantWindow(
  opt?: BrowserAssistantWindowOptions,
  { autoFind }: { autoFind?: boolean } = {}
): BrowserWindow {
  const opts: BrowserAssistantWindowOptions = opt ?? {}

  // 独立模式下用于区分"用户保存"vs"用户取消"
  let saved = false

  // Create the browser window.
  if (browserAssistantWindow) {
    browserAssistantWindow!.close()
  }
  browserAssistantWindow = new BrowserWindow({
    width: 800,
    minWidth: 800,
    height: 400,
    resizable: true,
    frame: true,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })
  browserAssistantWindow!.setAlwaysOnTop(true, 'normal')
  browserAssistantWindow!.focus()
  browserAssistantWindow!.setAlwaysOnTop(false)
  browserAssistantWindow.on('ready-to-show', () => {
    browserAssistantWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  let routePath = '#/browserAssistant'
  if (autoFind) {
    routePath = '#/browserAutoFind'
  }
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    browserAssistantWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + routePath)
  } else {
    browserAssistantWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + routePath
    )
  }

  // 幂等防御：重复 create 时先清掉旧 handler（close 是异步的，旧 closed 可能还没 fire）
  ipcMain.off('browser-config-saved')

  const onSaved = () => {
    saved = true
  }
  ipcMain.on('browser-config-saved', onSaved)

  browserAssistantWindow!.once('closed', () => {
    browserAssistantWindow = null
    ipcMain.off('browser-config-saved', onSaved)
    if (opts.standalone) {
      process.exit(saved ? 0 : 1)
    }
  })

  registerHandleWithWindow(
    browserAssistantWindow,
    'get-any-available-puppeteer-executable',
    async (_, { ignoreCached, noSave } = {}) => {
      return await getAnyAvailablePuppeteerExecutable({ ignoreCached, noSave })
    }
  )

  registerHandleWithWindow(
    browserAssistantWindow,
    'get-last-used-and-available-browser',
    async () => {
      return await getLastUsedAndAvailableBrowser()
    }
  )

  registerHandleWithWindow(
    browserAssistantWindow,
    'save-last-used-and-available-browser-info',
    async (_, payload) => {
      return await saveLastUsedAndAvailableBrowserInfo(payload)
    }
  )

  registerHandleWithWindow(browserAssistantWindow, 'download-browser-with-downloader', async () => {
    return await openBrowserDownloadWindow({
      windowOption: {
        parent: browserAssistantWindow!,
        modal: true,
        show: true
      }
    })
  })

  return browserAssistantWindow!
}
