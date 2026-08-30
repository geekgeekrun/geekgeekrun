import { BrowserWindow, ipcMain } from 'electron'
import { getAnyAvailablePuppeteerExecutable } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import {
  getLastUsedAndAvailableBrowser,
  saveLastUsedAndAvailableBrowserInfo
} from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { openBrowserDownloadWindow } from '../open-browser-download-window'

const channels = {
  getPuppeteerExec: 'get-any-available-puppeteer-executable',
  getLastBrowser: 'get-last-used-and-available-browser',
  saveLastBrowser: 'save-last-used-and-available-browser-info',
  downloadBrowser: 'download-browser-with-downloader',
  saved: 'browser-config-saved'
} as const

export interface BrowserAssistantIpcResult {
  /** 移除本次注册的全部 handler / listener */
  unregister: () => void
  /** 查询用户是否已保存配置（用于 standalone 模式决定 exit code） */
  getSaved: () => boolean
}

/**
 * 幂等注册浏览器助手窗口所需的全部 IPC handler / listener。
 *
 * 返回 unregister（清理）和 getSaved（查询保存状态）。
 */
export function registerBrowserAssistantIpc(win: BrowserWindow): BrowserAssistantIpcResult {
  // 独立模式下用于区分"用户保存" vs "用户取消"
  let saved = false

  const onSaved = () => {
    saved = true
  }

  // 幂等：先移除旧的（close 是异步的，旧 closed 可能还没 fire）
  ipcMain.off(channels.saved)
  ipcMain.removeHandler(channels.getPuppeteerExec)
  ipcMain.removeHandler(channels.getLastBrowser)
  ipcMain.removeHandler(channels.saveLastBrowser)
  ipcMain.removeHandler(channels.downloadBrowser)

  ipcMain.on(channels.saved, onSaved)

  ipcMain.handle(channels.getPuppeteerExec, async (_: unknown, opts: { ignoreCached?: boolean; noSave?: boolean } = {}) => {
    return await getAnyAvailablePuppeteerExecutable(opts)
  })

  ipcMain.handle(channels.getLastBrowser, async () => {
    return await getLastUsedAndAvailableBrowser()
  })

  ipcMain.handle(channels.saveLastBrowser, async (_: unknown, payload: unknown) => {
    return await saveLastUsedAndAvailableBrowserInfo(payload)
  })

  ipcMain.handle(channels.downloadBrowser, async () => {
    return await openBrowserDownloadWindow({
      windowOption: {
        parent: win,
        modal: true,
        show: true
      }
    })
  })

  return {
    unregister() {
      ipcMain.removeHandler(channels.getPuppeteerExec)
      ipcMain.removeHandler(channels.getLastBrowser)
      ipcMain.removeHandler(channels.saveLastBrowser)
      ipcMain.removeHandler(channels.downloadBrowser)
      ipcMain.off(channels.saved, onSaved)
    },
    getSaved() {
      return saved
    }
  }
}
