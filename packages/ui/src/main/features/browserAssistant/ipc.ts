import { BrowserWindow, ipcMain } from 'electron'
import { getAnyAvailablePuppeteerExecutable } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import {
  getLastUsedAndAvailableBrowser,
  saveLastUsedAndAvailableBrowserInfo,
  type BrowserInfo
} from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { openBrowserDownloadWindow } from '../open-browser-download-window'
import { savePlaywrightBrowserEngine } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-lookup/engine-preference'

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

/** 上一次注册的结果，用于「重复 create 时先清掉自己上一次的注册」 */
let lastRegistration: BrowserAssistantIpcResult | null = null

/**
 * 幂等注册浏览器助手窗口所需的全部 IPC handler / listener。
 *
 * 返回 unregister（清理）和 getSaved（查询保存状态）。
 */
export function registerBrowserAssistantIpc(
  win: BrowserWindow,
  opts: { standalone?: boolean } = {}
): BrowserAssistantIpcResult {
  // 独立模式下用于区分"用户保存" vs "用户取消"
  let saved = false

  const onSaved = () => {
    saved = true
    // 独立模式下由这里关窗——随主窗口打开时关窗由
    // `config-with-browser-assistant.ts` 的一次性监听负责，独立进程里没有它。
    if (opts.standalone) {
      win.close()
    }
  }

  // 幂等：只清掉本模块上一次的注册（close 是异步的，旧 closed 可能还没 fire）。
  // 原来这里是 `ipcMain.off(channels.saved)`——少传 listener 会抛
  // ERR_INVALID_ARG_TYPE，整个注册流程就此中断，与 cookieAssistant 同一个 bug。
  lastRegistration?.unregister()
  ipcMain.removeHandler(channels.getPuppeteerExec)
  ipcMain.removeHandler(channels.getLastBrowser)
  ipcMain.removeHandler(channels.saveLastBrowser)
  ipcMain.removeHandler(channels.downloadBrowser)

  ipcMain.on(channels.saved, onSaved)

  ipcMain.handle(
    channels.getPuppeteerExec,
    async (_: unknown, opts: { ignoreCached?: boolean; noSave?: boolean } = {}) => {
      return await getAnyAvailablePuppeteerExecutable(opts)
    }
  )

  ipcMain.handle(channels.getLastBrowser, async () => {
    return await getLastUsedAndAvailableBrowser()
  })

  ipcMain.handle(channels.saveLastBrowser, async (_: unknown, payload: BrowserInfo) => {
    return await saveLastUsedAndAvailableBrowserInfo(payload)
  })

  ipcMain.handle(
    channels.downloadBrowser,
    async (_: unknown, options: { engine?: 'firefox' | 'webkit' } = {}) => {
      const downloadedPath = await openBrowserDownloadWindow({
        windowOption: {
          parent: win,
          modal: true,
          show: true
        },
        engine: options.engine
      })
      if (options.engine) {
        await savePlaywrightBrowserEngine(options.engine)
      }
      return downloadedPath
    }
  )

  const registration: BrowserAssistantIpcResult = {
    unregister() {
      ipcMain.removeHandler(channels.getPuppeteerExec)
      ipcMain.removeHandler(channels.getLastBrowser)
      ipcMain.removeHandler(channels.saveLastBrowser)
      ipcMain.removeHandler(channels.downloadBrowser)
      ipcMain.off(channels.saved, onSaved)
      if (lastRegistration === registration) {
        lastRegistration = null
      }
    },
    getSaved() {
      return saved
    }
  }
  lastRegistration = registration
  return registration
}
