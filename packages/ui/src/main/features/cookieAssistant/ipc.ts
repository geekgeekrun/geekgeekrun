import { ChildProcess } from 'child_process'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import * as childProcess from 'node:child_process'
import * as JSONStream from 'JSONStream'
import { getReLaunchEntryArgs } from '../../utils/relaunch-args'
import { getLastUsedAndAvailableBrowser } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { configWithBrowserAssistant } from '../config-with-browser-assistant'

const channels = {
  cookieSaved: 'cookie-saved',
  launch: 'launch-bosszhipin-login-page-with-preload-extension',
  kill: 'kill-bosszhipin-login-page-with-preload-extension'
} as const

export interface CookieAssistantIpcResult {
  /** 移除本次注册的全部 handler / listener */
  unregister: () => void
  /** 查询用户是否已保存（用于 standalone 模式决定 exit code） */
  getSaved: () => boolean
  /** 杀掉子进程（窗口 closed 时调用） */
  killSubprocess: () => void
}

export interface CookieAssistantWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `process.exit()` */
  standalone?: boolean
}

/**
 * 幂等注册 Cookie 助手窗口所需的全部 IPC handler / listener。
 *
 * 管理跨窗口的子进程状态和保存状态。
 */
export function registerCookieAssistantIpc(
  win: BrowserWindow,
  _opts: CookieAssistantWindowOptions
): CookieAssistantIpcResult {
  // 独立模式下用于区分"用户完成登录" vs "用户取消"
  let saved = false

  // 跨 window.ts / ipc.ts 的子进程状态
  let subProcessOfBossZhipinLoginPageWithPreloadExtension: ChildProcess | null = null

  // 幂等防御：重复 create 时先清掉旧 handler（close 是异步的，旧 closed 可能还没 fire）
  ipcMain.off(channels.cookieSaved)
  ipcMain.off(channels.launch)
  ipcMain.off(channels.kill)

  const onCookieSaved = () => {
    saved = true
  }
  ipcMain.on(channels.cookieSaved, onCookieSaved)

  const launchHandler = async (ev: Electron.IpcMainEvent) => {
    try {
      subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
    } catch {
      //
    }
    let puppeteerExecutable = await getLastUsedAndAvailableBrowser()
    if (!puppeteerExecutable) {
      try {
        const parent = BrowserWindow.fromWebContents(ev.sender) || undefined
        await configWithBrowserAssistant({
          autoFind: true,
          windowOption: {
            parent,
            modal: !!parent,
            show: true
          }
        })
      } catch (error) {
        //
      }
      puppeteerExecutable = await getLastUsedAndAvailableBrowser()
    }
    if (!puppeteerExecutable) {
      await dialog.showMessageBox({
        type: `error`,
        message: `未找到可用的浏览器`,
        detail: `请重新运行本程序，按照提示安装、配置浏览器`
      })
      return
    }
    // 子进程（launchBossZhipinLoginPageWithPreloadExtension）已迁到 Playwright，它自己经
    // getLastUsedAndAvailableBrowser() 取 executablePath —— Playwright 不读
    // PUPPETEER_EXECUTABLE_PATH，故不再注入该环境变量。
    // 上面的解析仍需保留：它负责在记录缺失时拉起浏览器助手并落盘，子进程据此读到路径。
    const subProcessEnv = {
      ...process.env
    }
    subProcessOfBossZhipinLoginPageWithPreloadExtension = childProcess.spawn(
      process.argv[0],
      [...getReLaunchEntryArgs(), `--mode=launchBossZhipinLoginPageWithPreloadExtension`],
      {
        env: subProcessEnv,
        stdio: [null, null, null, 'pipe', 'ipc']
      }
    )
    subProcessOfBossZhipinLoginPageWithPreloadExtension!.stdio[3]!.pipe(JSONStream.parse()).on(
      'data',
      (raw: any) => {
        const data = raw
        switch (data.type) {
          case 'BOSS_ZHIPIN_COOKIE_COLLECTED': {
            win.webContents.send(data.type, data)
            break
          }
          default: {
            return
          }
        }
      }
    )

    subProcessOfBossZhipinLoginPageWithPreloadExtension!.once('exit', () => {
      win.webContents.send('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')
      subProcessOfBossZhipinLoginPageWithPreloadExtension = null
    })
  }
  ipcMain.on(channels.launch, launchHandler)

  const killHandler = async () => {
    try {
      subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
    } catch {
      //
    } finally {
      subProcessOfBossZhipinLoginPageWithPreloadExtension = null
    }
  }
  ipcMain.on(channels.kill, killHandler)

  return {
    unregister() {
      ipcMain.off(channels.launch, launchHandler)
      ipcMain.off(channels.kill, killHandler)
      ipcMain.off(channels.cookieSaved, onCookieSaved)
    },
    getSaved() {
      return saved
    },
    killSubprocess() {
      try {
        subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
      } catch {
        //
      }
    }
  }
}
