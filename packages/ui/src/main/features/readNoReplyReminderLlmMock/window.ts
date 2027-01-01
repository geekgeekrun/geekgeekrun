import { app, BrowserWindow } from 'electron'
import { getWindowBackgroundColor } from '../../utils/appearance-theme'
import { trackWindowLifecycle } from '../../utils/gtag/window-lifecycle'
import path from 'path'
import { URL } from 'node:url'
import { registerReadNoReplyReminderLlmMockIpc } from './ipc'

export let readNoReplyReminderLlmMockWindow: BrowserWindow | null = null

export interface ReadNoReplyReminderLlmMockWindowOptions
  extends Electron.BrowserWindowConstructorOptions {
  /** 独立模式：进程只开这一个窗口，关闭后 `app.quit()` */
  standalone?: boolean
}

interface ReadNoReplyReminderLlmMockWindowExtra {
  autoReminderConfig?: Record<string, string>
}

/**
 * 创建"已读不回自动复聊 LLM 测试"窗口，并注册其所需的全部 IPC handler（幂等）。
 *
 * 此工厂函数是 LLM 测试助手的唯一入口：
 * - **随主窗口打开**：由 `ipc/index.ts` 的 `test-llm-config-effect` handler 调用。
 * - **独立模式**：由 `main/index.ts` 的 `--mode=readNoReplyReminderLlmMock` 分支调用，
 *   关闭后进程自动退出。
 */
export function createReadNoReplyReminderLlmMockWindow(
  opt?: ReadNoReplyReminderLlmMockWindowOptions,
  { autoReminderConfig }: ReadNoReplyReminderLlmMockWindowExtra = {}
): BrowserWindow {
  const opts: ReadNoReplyReminderLlmMockWindowOptions = opt ?? {}

  // Singleton focus logic
  if (readNoReplyReminderLlmMockWindow) {
    readNoReplyReminderLlmMockWindow.show()
    return readNoReplyReminderLlmMockWindow
  }

  readNoReplyReminderLlmMockWindow = new BrowserWindow({
    width: 600,
    height: 800,
    resizable: false,
    show: false,
    backgroundColor: getWindowBackgroundColor(),
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })
  trackWindowLifecycle(readNoReplyReminderLlmMockWindow, 'read-no-reply-reminder-llm-mock')

  readNoReplyReminderLlmMockWindow.on('ready-to-show', () => {
    readNoReplyReminderLlmMockWindow!.show()
  })

  // Load URL: dev vs prod (with autoReminderConfig appended as search params)
  let urlObj: URL
  if (process.env.NODE_ENV === 'development' && process.env['ELECTRON_RENDERER_URL']) {
    urlObj = new URL(process.env['ELECTRON_RENDERER_URL'] + '#/readNoReplyReminderLlmMock')
  } else {
    urlObj = new URL(
      'file://' + path.join(__dirname, '../renderer/index.html') + '#/readNoReplyReminderLlmMock'
    )
  }

  for (const [k, v] of Object.entries(autoReminderConfig || {})) {
    urlObj.searchParams.append(k, v)
  }
  readNoReplyReminderLlmMockWindow.loadURL(String(urlObj))

  // Register IPC (幂等)
  const unregisterIpc = registerReadNoReplyReminderLlmMockIpc(readNoReplyReminderLlmMockWindow)

  readNoReplyReminderLlmMockWindow.once('closed', () => {
    unregisterIpc()
    readNoReplyReminderLlmMockWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return readNoReplyReminderLlmMockWindow!
}
