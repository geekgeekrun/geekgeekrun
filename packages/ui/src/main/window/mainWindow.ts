import { BrowserWindow, shell } from 'electron'
import { getWindowBackgroundColor } from '../utils/appearance-theme'
import { trackWindowLifecycle } from '../utils/gtag/window-lifecycle'
import path from 'path'
import { openDevTools } from '../commands'
import { daemonEE } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import {
  isSimulationWorkerRunning,
  notifySimulationWorkerExited
} from '../features/mock-preview'
export let mainWindow: BrowserWindow | null = null

export function createMainWindow(): BrowserWindow {
  // Create the browser window.
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    minWidth: 1280,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    ...(process.platform === 'linux'
      ? {
          /* icon */
        }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  trackWindowLifecycle(mainWindow, 'main')

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })
  mainWindow.on('ready-to-show', async () => {
    process.env.NODE_ENV === 'development' &&
      setTimeout(() => {
        mainWindow && openDevTools(mainWindow)
      }, 500)
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'))
  }

  mainWindow!.once('closed', () => {
    mainWindow = null
  })
  daemonEE.on('message', (message) => {
    if (message.type === 'worker-to-gui-message') {
      mainWindow?.webContents?.send('worker-to-gui-message', message)
    }
    if (message.type === 'worker-exited') {
      // 全局转发一次，而不是在各个「启动任务」的 IPC handler 里各注册一份：
      // 那些监听每启动一次就多一个且从不移除，而且只在界面自己启动任务时
      // 才存在——Agent（MCP）启动的任务退出时，界面根本收不到。
      //
      // 模拟运行与真实开聊共用同一个 workerId，只有主进程知道这次是哪一种。
      // 必须在 `notifySimulationWorkerExited` 把状态清掉**之前**取判定结果；
      // 且只有那个 worker 的退出才可能与模拟运行有关，别的 worker 退出不能
      // 顺带把「模拟运行中」清掉。
      const isSimulation =
        message.workerId === 'geekAutoStartWithBossMain' && isSimulationWorkerRunning()
      if (isSimulation) {
        notifySimulationWorkerExited(message)
      }
      mainWindow?.webContents?.send('worker-exited', { ...message, isSimulation })
    }
  })
  daemonEE.on('error', (err) => {
    console.log(err)
  })
  return mainWindow!
}
