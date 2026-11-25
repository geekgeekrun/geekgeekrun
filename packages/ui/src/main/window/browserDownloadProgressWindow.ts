import { ChildProcess } from 'child_process'
import { BrowserWindow, ipcMain } from 'electron'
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
import {
  PLAYWRIGHT_DOWNLOAD_ERROR,
  PlaywrightBrowserDownloader,
  PlaywrightBrowserDownloadError,
  type ManagedBrowserEngine
} from '../flow/DOWNLOAD_DEPENDENCIES/utils/playwright-browser-downloader'
import { playwrightBrowsersPath } from '../flow/DOWNLOAD_DEPENDENCIES/utils/browser-lookup/playwright-path'

export interface BrowserDownloadProgressWindowOptions {
  engine?: ManagedBrowserEngine
}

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
  opt?: Electron.BrowserWindowConstructorOptions,
  options: BrowserDownloadProgressWindowOptions = {}
): BrowserWindow {
  // Create the browser window.
  if (browserDownloadProgressWindow) {
    browserDownloadProgressWindow!.close()
  }
  const win = new BrowserWindow({
    width: 600,
    height: 220,
    resizable: false,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opt
  })
  browserDownloadProgressWindow = win

  win.on('ready-to-show', () => {
    win.show()
  })

  const route = options.engine
    ? `#/browserDownloadProgress?engine=${options.engine}`
    : '#/browserDownloadProgress'
  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + route)
  } else {
    win.loadURL('file://' + path.join(__dirname, '../renderer/index.html') + route)
  }

  let subProcessOfCheckAndDownloadDependencies: ChildProcess | null = null
  let playwrightDownloader: PlaywrightBrowserDownloader | null = null
  let mockCancelled = false

  const runMockPlaywrightDownload = async (engine: ManagedBrowserEngine): Promise<string> => {
    mockCancelled = false
    win.webContents.send('PLAYWRIGHT_DOWNLOAD_PROGRESS', { engine, percent: null })
    for (const percent of [25, 50, 75, 100]) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      if (mockCancelled || win.isDestroyed()) {
        throw new PlaywrightBrowserDownloadError(PLAYWRIGHT_DOWNLOAD_ERROR.USER_CANCELLED)
      }
      win.webContents.send('PLAYWRIGHT_DOWNLOAD_PROGRESS', { engine, percent })
    }
    const mockPath = path.join(playwrightBrowsersPath, `mock-${engine}`, `${engine}.exe`)
    fs.mkdirSync(path.dirname(mockPath), { recursive: true })
    fs.writeFileSync(mockPath, '')
    return mockPath
  }

  registerHandleWithWindow(win, 'setup-dependencies', async () => {
    const engine = options.engine
    if (engine) {
      if (playwrightDownloader) return
      if (process.env.GEEKGEEKRUN_PLAYWRIGHT_DOWNLOAD_MOCK === '1') {
        return await runMockPlaywrightDownload(engine)
      }
      playwrightDownloader = new PlaywrightBrowserDownloader({
        onProgress: (percent) => {
          win.webContents.send('PLAYWRIGHT_DOWNLOAD_PROGRESS', {
            engine,
            percent
          })
        }
      })
      try {
        return await playwrightDownloader.download(engine)
      } finally {
        playwrightDownloader = null
      }
    }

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
        const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
        if (!data) return
        switch (data.type) {
          case 'NEED_RESETUP_DEPENDENCIES':
          case 'PUPPETEER_DOWNLOAD_PROGRESS': {
            win.webContents.send(String(data.type), data)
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
    mockCancelled = true
    playwrightDownloader?.cancel()
    playwrightDownloader = null
    try {
      subProcessOfCheckAndDownloadDependencies?.kill()
    } catch {
      //
    } finally {
      subProcessOfCheckAndDownloadDependencies = null
    }
  }
  win.once('closed', () => {
    killHandler()
  })
  win.once('closed', () => {
    if (browserDownloadProgressWindow === win) {
      browserDownloadProgressWindow = null
    }
  })

  return win
}
