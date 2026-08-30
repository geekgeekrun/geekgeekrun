import { ChildProcess } from 'child_process'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { getReLaunchEntryArgs } from '../utils/relaunch-args'
import path from 'path'
import * as childProcess from 'node:child_process'
import * as JSONStream from 'JSONStream'
import { getLastUsedAndAvailableBrowser } from '../flow/DOWNLOAD_DEPENDENCIES/utils/browser-history'
import { configWithBrowserAssistant } from '../features/config-with-browser-assistant'

export let cookieAssistantWindow: BrowserWindow | null = null

export interface CookieAssistantWindowOptions extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
}

export function createCookieAssistantWindow(
  opt?: CookieAssistantWindowOptions
): BrowserWindow {
  const opts: CookieAssistantWindowOptions = opt ?? {}

  // 独立模式下用于区分"用户完成登录"vs"用户取消"
  let saved = false

  // Create the browser window.
  if (cookieAssistantWindow) {
    cookieAssistantWindow!.show()
  }
  cookieAssistantWindow = new BrowserWindow({
    width: 960,
    height: 720,
    resizable: true,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })
  cookieAssistantWindow!.setAlwaysOnTop(true, 'normal')
  cookieAssistantWindow!.focus()
  cookieAssistantWindow!.setAlwaysOnTop(false)
  cookieAssistantWindow.on('ready-to-show', () => {
    cookieAssistantWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    cookieAssistantWindow.loadURL(process.env['ELECTRON_RENDERER_URL'] + '#/cookieAssistant')
  } else {
    cookieAssistantWindow.loadURL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/cookieAssistant'
    )
  }

  let subProcessOfBossZhipinLoginPageWithPreloadExtension: ChildProcess | null = null

  // ─── 所有 IPC handler 先定义、先注册，再绑定 closed 清理回调 ───
  // 幂等防御：重复 create 时先清掉旧 handler（close 是异步的，旧 closed 可能还没 fire）
  ipcMain.off('cookie-saved')
  ipcMain.off('launch-bosszhipin-login-page-with-preload-extension')
  ipcMain.off('kill-bosszhipin-login-page-with-preload-extension')

  const onCookieSaved = () => {
    saved = true
  }
  ipcMain.on('cookie-saved', onCookieSaved)

  const launchHandler = async (ev) => {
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
      (raw) => {
        const data = raw
        switch (data.type) {
          case 'BOSS_ZHIPIN_COOKIE_COLLECTED': {
            cookieAssistantWindow?.webContents.send(data.type, data)
            break
          }
          default: {
            return
          }
        }
      }
    )

    subProcessOfBossZhipinLoginPageWithPreloadExtension!.once('exit', () => {
      cookieAssistantWindow?.webContents.send('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')
      subProcessOfBossZhipinLoginPageWithPreloadExtension = null
    })
  }
  ipcMain.on('launch-bosszhipin-login-page-with-preload-extension', launchHandler)

  const killHandler = async () => {
    try {
      subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
    } catch {
      //
    } finally {
      subProcessOfBossZhipinLoginPageWithPreloadExtension = null
    }
  }
  ipcMain.on('kill-bosszhipin-login-page-with-preload-extension', killHandler)

  // 此时所有 handler 都已定义，可以安全引用
  cookieAssistantWindow!.once('closed', () => {
    subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
    ipcMain.off('launch-bosszhipin-login-page-with-preload-extension', launchHandler)
    ipcMain.off('kill-bosszhipin-login-page-with-preload-extension', killHandler)
    ipcMain.off('cookie-saved', onCookieSaved)
    cookieAssistantWindow = null
    if (opts.standalone) {
      process.exit(saved ? 0 : 1)
    }
  })

  return cookieAssistantWindow!
}
