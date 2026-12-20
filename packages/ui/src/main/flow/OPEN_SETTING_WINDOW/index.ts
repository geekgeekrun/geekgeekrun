import { app, BrowserWindow, ipcMain, globalShortcut } from 'electron'
import { electronApp, optimizer } from '@electron-toolkit/utils'
import { createMainWindow } from '../../window/mainWindow'
import './app-menu'
import initIpc from './ipc'
import gtag from '../../utils/gtag'
import initPublicIpc from '../../utils/initPublicIpc'
import { emitAppStateSnapshotIfChanged } from '../../features/app-state-snapshot'
import { handleSecondInstanceArgv } from '../../features/second-instance'
import { closeDaemonClient } from './connect-to-daemon'
import {
  forceRestartDaemon,
  retryDaemonStartup,
  startDaemonForStartup,
  terminatePendingLaunch,
  waitForStartupResult
} from './launch-daemon'
import type { DaemonLaunchResult } from '../../../common/startup-contract'
import { STARTUP_IPC } from '../../../common/startup-contract'

function startupFailure(err: unknown): DaemonLaunchResult {
  return {
    ok: false,
    reason: 'spawn-error',
    message: err instanceof Error ? err.message : String(err)
  }
}

function withStartupFailure(promise: Promise<DaemonLaunchResult>): Promise<DaemonLaunchResult> {
  return promise.catch(startupFailure)
}

export function openSettingWindow() {
  // 单例：拿不到锁说明已经有一个实例在跑。
  //
  // `requestSingleInstanceLock()` 本就会把**本进程的 argv** 送到首实例的
  // `second-instance` 事件上——此前首实例根本没有监听，于是参数被静默丢弃，
  // 「用某个 --mode 再次启动应用」这一操作无法生效。那正是 P5 让各助手独立成
  // --mode 的前提，所以在这里补上监听。
  if (!app.requestSingleInstanceLock()) {
    console.log('[single-instance] 已有实例在运行，本次启动的参数已转交给它')
    app.exit(0)
    return
  }

  /**
   * 主窗口真正显示后才开始拉起守护进程。
   *
   * 拉起过程里有同步的 PowerShell / ps 查询（进程身份核验）；如果在
   * `ready-to-show` 之前执行，可能阻塞主进程事件循环，让窗口迟迟不出现。
   */
  let resolveWindowShown!: () => void
  const windowShown = new Promise<void>((resolve) => {
    resolveWindowShown = resolve
  })

  // 启动状态 IPC：窗口创建后由 BootstrapSplash 调用。
  // 返回结果对象而不是 reject——渲染层要拿 reason / message / canForce；
  // 这里的 catch 是最后一道兜底，避免渲染层永远停在 loading。
  ipcMain.handle(STARTUP_IPC.wait, async () => {
    await windowShown
    return withStartupFailure(waitForStartupResult())
  })
  ipcMain.handle(STARTUP_IPC.retry, () => withStartupFailure(retryDaemonStartup()))
  ipcMain.handle(STARTUP_IPC.forceRestart, () => withStartupFailure(forceRestartDaemon()))
  ipcMain.handle(STARTUP_IPC.quit, async () => {
    try {
      await terminatePendingLaunch()
    } catch (err) {
      console.error('[open-setting-window] 退出前清理失败:', err)
    } finally {
      app.exit(0)
    }
  })

  app.on('second-instance', (_event, argv) => {
    handleSecondInstanceArgv(argv, {
      focusExistingWindow: () => {
        const [existing] = BrowserWindow.getAllWindows()
        if (!existing) {
          // 窗口都关了但进程还在（macOS 常态）：重新开一个
          createMainWindow()
          return
        }
        if (existing.isMinimized()) {
          existing.restore()
        }
        existing.show()
        existing.focus()
      }
      // openMode 由 P5 接上；在此之前带 mode 的第二实例一律退回聚焦，
      // 而不是静默丢弃（「点了图标没反应」是最难排查的那类问题）
    })
  })

  const whenReadyPromise = app.whenReady()

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  whenReadyPromise.then(() => {
    // Set app user model id for windows
    electronApp.setAppUserModelId('com.electron')

    // Default open or close DevTools by F12 in development
    // and ignore CommandOrControl + R in production.
    // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    const win = createMainWindow()

    // 窗口先出现；守护进程在 ready-to-show 之后才在后台启动，
    // 启动状态由 splash 的 wait 共享。
    const kickoffStartup = (): void => {
      resolveWindowShown()
      void startDaemonForStartup()
        .then((result) => {
          if (!result.ok) {
            console.error('[open-setting-window] 守护进程启动失败:', result.message)
          }
        })
        .catch((err) => {
          console.error('[open-setting-window] 启动守护进程异常:', err)
        })
    }
    if (win.isVisible()) {
      kickoffStartup()
    } else {
      win.once('ready-to-show', kickoffStartup)
    }

    // IPC test
    ipcMain.on('ping', () => console.log('pong'))
    initPublicIpc()
    initIpc()

    app.on('activate', function () {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })

    gtag('ui_ready')
    emitAppStateSnapshotIfChanged()
  })

  // Quit when all windows are closed, except on macOS. There, it's common
  // for applications and their menu bar to stay active until the user quits
  // explicitly with Cmd + Q.
  app.on('window-all-closed', () => {
    app.quit()
  })

  // In this file you can include the rest of your app"s specific main process
  // code. You can also put them in separate files and require them here.

  // short cut
  whenReadyPromise.then(() => {
    // Register a 'Command+Option+Shift+/' shortcut listener.
    globalShortcut.register('Command+Option+Shift+/', () => {
      console.log('Command+Option+Shift+/ is pressed')
      app.exit(0)
    })
    app.once('quit', () => {
      globalShortcut.unregister('Command+Option+Shift+/')
    })
  })

  // 会话身份由启动链里的 WS 建连（session-established）承担，
  // 不再额外发一次 HTTP ping。
  app.on('window-all-closed', closeDaemonClient)
  app.on('before-quit', closeDaemonClient)
}
