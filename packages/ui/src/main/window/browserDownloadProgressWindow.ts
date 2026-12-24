import { ChildProcess } from 'child_process'
import { trackWindowLifecycle } from '../utils/gtag/window-lifecycle'
import { BrowserWindow, ipcMain } from 'electron'
import { getWindowBackgroundColor } from '../utils/appearance-theme'
import { getReLaunchEntryArgs } from '../utils/relaunch-args'
import path from 'path'
import * as childProcess from 'node:child_process'
import * as fs from 'node:fs'
import {
  isDownloadSuccess,
  resolveDownloadFailure,
  type DownloadErrorPayload
} from '../flow/DOWNLOAD_DEPENDENCIES/protocol'
import { cacheDir } from '../constant'
import { EXPECT_CHROMIUM_BUILD_ID } from '../../common/constant'
import * as puppeteerManager from '@puppeteer/browsers'

export let browserDownloadProgressWindow: BrowserWindow | null = null

const registerHandleWithWindow = (
  win: BrowserWindow,
  ...args: Parameters<typeof ipcMain.handle>
) => {
  const [channel, handler] = args
  ipcMain.handle(channel, handler)
  win.once('closed', () => ipcMain.removeHandler(channel))
}

export function createBrowserDownloadProgressWindow(
  opt?: Electron.BrowserWindowConstructorOptions
): BrowserWindow {
  // Create the browser window.
  if (browserDownloadProgressWindow) {
    browserDownloadProgressWindow!.close()
  }
  browserDownloadProgressWindow = new BrowserWindow({
    width: 600,
    height: 200,
    resizable: false,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opt
  })
  trackWindowLifecycle(browserDownloadProgressWindow, 'standalone:browser-download-progress')

  browserDownloadProgressWindow.on('ready-to-show', () => {
    browserDownloadProgressWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    browserDownloadProgressWindow.loadURL(
      process.env['ELECTRON_RENDERER_URL'] + '#/browserDownloadProgress'
    )
  } else {
    browserDownloadProgressWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/browserDownloadProgress'
    )
  }

  let subProcessOfCheckAndDownloadDependencies: ChildProcess | null = null
  registerHandleWithWindow(browserDownloadProgressWindow, 'setup-dependencies', async () => {
    if (subProcessOfCheckAndDownloadDependencies) {
      return
    }
    subProcessOfCheckAndDownloadDependencies = childProcess.spawn(
      process.argv[0],
      [...getReLaunchEntryArgs(), `--mode=downloadDependenciesForInit`],
      {
        // fd 3 是 IPC 通道；子进程用 process.send 回传进度/错误
        stdio: [null, null, null, 'ipc']
      }
    )
    return new Promise((resolve, reject) => {
      let lastError: DownloadErrorPayload | null = null
      subProcessOfCheckAndDownloadDependencies!.on('message', (raw) => {
        const data =
          raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
        if (!data) return
        switch (data.type) {
          case 'NEED_RESETUP_DEPENDENCIES':
          case 'PUPPETEER_DOWNLOAD_PROGRESS': {
            browserDownloadProgressWindow?.webContents.send(String(data.type), data)
            break
          }
          case 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR': {
            lastError = data as DownloadErrorPayload
            console.error(data)
            break
          }
          default: {
            return
          }
        }
      })
      subProcessOfCheckAndDownloadDependencies!.once('exit', (exitCode) => {
        const executablePath = puppeteerManager.computeExecutablePath({
          browser: puppeteerManager.Browser.CHROME,
          cacheDir,
          buildId: EXPECT_CHROMIUM_BUILD_ID
        })
        if (isDownloadSuccess(exitCode, executablePath, fs.existsSync)) {
          resolve(executablePath)
        } else {
          reject(resolveDownloadFailure(lastError))
        }
        subProcessOfCheckAndDownloadDependencies = null
      })
    })
  })

  const killHandler = async () => {
    try {
      subProcessOfCheckAndDownloadDependencies?.kill()
    } catch {
      //
    } finally {
      subProcessOfCheckAndDownloadDependencies = null
    }
  }
  browserDownloadProgressWindow.once('closed', () => {
    killHandler()
  })
  browserDownloadProgressWindow.once('closed', () => {
    browserDownloadProgressWindow = null
  })

  return browserDownloadProgressWindow!
}
