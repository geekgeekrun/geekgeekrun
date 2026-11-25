import { ipcMain } from 'electron'
import {
  createBrowserDownloadProgressWindow,
  browserDownloadProgressWindow,
  type BrowserDownloadProgressWindowOptions
} from '../window/browserDownloadProgressWindow'

export async function openBrowserDownloadWindow({
  windowOption,
  engine
}: {
  windowOption?: Electron.BrowserWindowConstructorOptions
  engine?: BrowserDownloadProgressWindowOptions['engine']
} = {}) {
  return new Promise((resolve, reject) => {
    createBrowserDownloadProgressWindow({ ...windowOption }, { engine })

    let processDone = false
    let pathOfDownloadedBrowser = null
    function handler(_, executablePath) {
      pathOfDownloadedBrowser = executablePath
      processDone = true
      browserDownloadProgressWindow!.close()
    }
    ipcMain.once('browser-download-done', handler)
    browserDownloadProgressWindow!.once('closed', () => {
      ipcMain.off('browser-download-done', handler)
      if (processDone) {
        resolve(pathOfDownloadedBrowser)
      } else {
        reject(new Error('USER_CANCELLED_CONFIG_BROWSER'))
      }
    })
  })
}
