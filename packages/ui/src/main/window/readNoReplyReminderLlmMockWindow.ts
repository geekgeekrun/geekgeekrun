import { app, BrowserWindow, ipcMain } from 'electron'
import path from 'path'
import { URL } from 'node:url'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { requestNewMessageContent } from '../flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import { RequestSceneEnum } from '../features/llm-request-log'
import gtag from '../utils/gtag'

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

  // Create the browser window.
  if (readNoReplyReminderLlmMockWindow) {
    readNoReplyReminderLlmMockWindow!.show()
  }
  readNoReplyReminderLlmMockWindow = new BrowserWindow({
    width: 600,
    height: 800,
    resizable: false,
    show: false,
    autoHideMenuBar: true,
    frame: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      sandbox: false
    },
    ...opts
  })

  readNoReplyReminderLlmMockWindow.on('ready-to-show', () => {
    readNoReplyReminderLlmMockWindow!.show()
  })

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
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

  // --- IPC handler 注册（幂等） ---

  // 1. request-llm-for-test：renderer 请求 LLM 回复
  const requestLlmChannel = 'request-llm-for-test'
  ipcMain.removeHandler(requestLlmChannel)
  ipcMain.handle(requestLlmChannel, async (_, requestPayload) => {
    return await requestNewMessageContent(requestPayload.messageList, {
      requestScene: RequestSceneEnum.testing,
      llmConfigIdForPick: requestPayload.llmConfigIdForPick ?? null
    })
  })

  // 2. get-llm-config-for-test：renderer 读取 LLM 配置列表
  const getLlmConfigChannel = 'get-llm-config-for-test'
  ipcMain.removeHandler(getLlmConfigChannel)
  ipcMain.handle(getLlmConfigChannel, async () => {
    return await readConfigFile('llm.json')
  })

  // 3. close-read-no-reply-reminder-llm-mock-window：renderer 请求关闭
  const closeChannel = 'close-read-no-reply-reminder-llm-mock-window'
  ipcMain.removeAllListeners(closeChannel)
  const closeListener = () => {
    readNoReplyReminderLlmMockWindow?.close()
    gtag('mock_chat_window_closed')
  }
  ipcMain.on(closeChannel, closeListener)

  readNoReplyReminderLlmMockWindow!.once('closed', () => {
    ipcMain.removeHandler(requestLlmChannel)
    ipcMain.removeHandler(getLlmConfigChannel)
    ipcMain.off(closeChannel, closeListener)
    readNoReplyReminderLlmMockWindow = null
    if (opts.standalone) {
      app.quit()
    }
  })

  return readNoReplyReminderLlmMockWindow!
}
