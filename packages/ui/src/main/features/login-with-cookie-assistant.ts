import { ipcMain } from 'electron'
import { createCookieAssistantWindow, cookieAssistantWindow } from './cookieAssistant/window'

export async function loginWithCookieAssistant({
  windowOption,
  autoLaunch,
  autoSaveOnCookieCollected
}: {
  windowOption?: Electron.BrowserWindowConstructorOptions
  autoLaunch?: boolean
  autoSaveOnCookieCollected?: boolean
} = {}) {
  return new Promise((resolve, reject) => {
    createCookieAssistantWindow({
      ...windowOption,
      autoLaunch,
      autoSaveOnCookieCollected
    })

    let processDone = false
    function handler() {
      processDone = true
      cookieAssistantWindow.close()
    }
    ipcMain.once('cookie-saved', handler)
    cookieAssistantWindow.once('closed', () => {
      ipcMain.off('cookie-saved', handler)
      if (processDone) {
        resolve(true)
      } else {
        reject(new Error('USER_CANCELLED_LOGIN'))
      }
    })
  })
}
