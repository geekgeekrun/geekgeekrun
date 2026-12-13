import { ChildProcess } from 'child_process'
import { BrowserWindow, dialog, ipcMain } from 'electron'
import * as childProcess from 'node:child_process'
import * as JSONStream from 'JSONStream'
import { getReLaunchEntryArgs } from '../../utils/relaunch-args'
import { resolveChromiumBrowser } from '../../flow/DOWNLOAD_DEPENDENCIES/utils/puppeteer-executable'
import { configWithBrowserAssistant } from '../config-with-browser-assistant'

const channels = {
  cookieSaved: 'cookie-saved',
  launch: 'launch-bosszhipin-login-page-with-preload-extension',
  kill: 'kill-bosszhipin-login-page-with-preload-extension',
  getOptions: 'cookie-assistant:get-options'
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
  /** 窗口加载后自动启动登录页浏览器（OOBE 使用；默认关闭） */
  autoLaunch?: boolean
  /** 采集到 Cookie 后自动保存并关闭（OOBE 使用；默认关闭） */
  autoSaveOnCookieCollected?: boolean
}

/**
 * 上一次注册的结果。
 *
 * 用来做「重复 create 时先清掉**自己**上一次的注册」——窗口 close 是异步的，
 * 旧窗口的 `closed` 可能还没 fire 就又开了一个。
 *
 * 此前这里写的是 `ipcMain.off(channel)`（不传 listener）。那**不是**「清掉该频道
 * 全部监听」的写法：`ipcMain.off` 继承自 EventEmitter，第二个参数必填，
 * 少传会抛 `ERR_INVALID_ARG_TYPE`——而它恰好在 `loadURL` 之后执行，于是窗口正常
 * 显示、三个 handler 一个都没注册上，点「启动浏览器」毫无反应。
 * TypeScript 本来报了这条（TS2554），但它落在类型棘轮的基线里，没人看见。
 *
 * 也不能改成 `removeAllListeners(channel)`：`cookie-saved` 还有
 * `login-with-cookie-assistant.ts` 的一次性 Promise 监听，整频道清掉会把它一起误伤。
 */
let lastRegistration: CookieAssistantIpcResult | null = null

/**
 * 幂等注册 Cookie 助手窗口所需的全部 IPC handler / listener。
 *
 * 管理跨窗口的子进程状态和保存状态。
 */
export function registerCookieAssistantIpc(
  win: BrowserWindow,
  opts: CookieAssistantWindowOptions
): CookieAssistantIpcResult {
  // 独立模式下用于区分"用户完成登录" vs "用户取消"
  let saved = false

  // 跨 window.ts / ipc.ts 的子进程状态
  let subProcessOfBossZhipinLoginPageWithPreloadExtension: ChildProcess | null = null

  /**
   * 往渲染层发消息，窗口已销毁就什么也不做。
   *
   * 子进程的 `exit` / `data` 回调不由窗口的生命周期决定：用户保存或取消 → 窗口关闭 →
   * `closed` 里 `killSubprocess()` → 子进程退出 → 回调触发，此时窗口早已销毁。
   * 对已销毁的窗口取 `webContents` 会抛 `TypeError: Object has been destroyed`，
   * 在主进程里就是一个未捕获异常（会弹出 Electron 的错误对话框）。
   * `isDestroyed()` 在销毁后仍可安全调用，所以先问它。
   */
  const safeSendToWindow = (channel: string, ...args: unknown[]): void => {
    if (win.isDestroyed()) {
      return
    }
    win.webContents.send(channel, ...args)
  }

  // 幂等防御：只清掉本模块上一次的注册，不碰别人在同频道上的监听
  lastRegistration?.unregister()

  ipcMain.handle(channels.getOptions, () => ({
    autoLaunch: opts.autoLaunch === true,
    autoSaveOnCookieCollected: opts.autoSaveOnCookieCollected === true
  }))

  const onCookieSaved = () => {
    saved = true
    // 独立模式下**必须由这里关窗**。随主窗口打开时，关窗由调用方
    // （`login-with-cookie-assistant.ts`）的一次性监听负责；独立进程里没有那个调用方，
    // 不关的话：窗口停在原地、进程不退出（退出码在 `closed` 里才给），
    // 发起界面请求的任务于是永远挂着等。
    if (opts.standalone) {
      win.close()
    }
  }
  ipcMain.on(channels.cookieSaved, onCookieSaved)

  const launchHandler = async (ev: Electron.IpcMainEvent) => {
    try {
      subProcessOfBossZhipinLoginPageWithPreloadExtension?.kill()
    } catch {
      //
    }
    let puppeteerExecutable = await resolveChromiumBrowser()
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
      puppeteerExecutable = await resolveChromiumBrowser()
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
    const child = childProcess.spawn(
      process.argv[0],
      [...getReLaunchEntryArgs(), `--mode=launchBossZhipinLoginPageWithPreloadExtension`],
      {
        env: subProcessEnv,
        stdio: [null, null, null, 'pipe', 'ipc']
      }
    )
    subProcessOfBossZhipinLoginPageWithPreloadExtension = child
    child.stdio[3]!.pipe(JSONStream.parse()).on('data', (raw: any) => {
      const data = raw
      switch (data.type) {
        case 'BOSS_ZHIPIN_COOKIE_COLLECTED': {
          safeSendToWindow(data.type, data)
          break
        }
        default: {
          return
        }
      }
    })

    child.once('exit', () => {
      // 旧进程的 exit 是**异步**到达的：重新点「启动浏览器」会先杀旧的、再起新的，
      // 此时当前持有的已经是新进程。无条件置空会把新进程的句柄抹掉
      // （之后既关不掉也杀不了），并且还会错误地告诉渲染层「登录页已关闭」。
      // 只有当前持有的就是它（或已被 kill 处理置空）时才收尾。
      if (
        subProcessOfBossZhipinLoginPageWithPreloadExtension !== null &&
        subProcessOfBossZhipinLoginPageWithPreloadExtension !== child
      ) {
        return
      }
      safeSendToWindow('BOSS_ZHIPIN_LOGIN_PAGE_CLOSED')
      if (subProcessOfBossZhipinLoginPageWithPreloadExtension === child) {
        subProcessOfBossZhipinLoginPageWithPreloadExtension = null
      }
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

  const registration: CookieAssistantIpcResult = {
    unregister() {
      ipcMain.removeHandler(channels.getOptions)
      ipcMain.off(channels.launch, launchHandler)
      ipcMain.off(channels.kill, killHandler)
      ipcMain.off(channels.cookieSaved, onCookieSaved)
      if (lastRegistration === registration) {
        lastRegistration = null
      }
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
  lastRegistration = registration
  return registration
}
