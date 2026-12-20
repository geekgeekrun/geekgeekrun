import { BrowserWindow, ipcMain } from 'electron'
import { readConfigFile } from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { requestNewMessageContent } from '../../flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation'
import { RequestSceneEnum } from '../llm-request-log'
import gtag from '../../utils/gtag'

const requestLlmChannel = 'request-llm-for-test'
const getLlmConfigChannel = 'get-llm-config-for-test'
const closeChannel = 'close-read-no-reply-reminder-llm-mock-window'

/**
 * 幂等注册"已读不回自动复聊 LLM 测试"窗口所需的 IPC handler / listener。
 *
 * 返回一个 unregister 函数，调用后移除本次注册的 handler / listener。
 */
export function registerReadNoReplyReminderLlmMockIpc(
  win: BrowserWindow
): () => void {
  const onRequestLlm = async (_: unknown, requestPayload: any) => {
    return await requestNewMessageContent(requestPayload.messageList, {
      requestScene: RequestSceneEnum.testing,
      llmConfigIdForPick: requestPayload.llmConfigIdForPick ?? null
    })
  }

  const onGetLlmConfig = async () => {
    return await readConfigFile('llm.json')
  }

  const onClose = () => {
    win.close()
    gtag('mock_chat_window_closed')
  }

  // 幂等：先移除旧的
  ipcMain.removeHandler(requestLlmChannel)
  ipcMain.removeHandler(getLlmConfigChannel)
  ipcMain.removeAllListeners(closeChannel)

  ipcMain.handle(requestLlmChannel, onRequestLlm)
  ipcMain.handle(getLlmConfigChannel, onGetLlmConfig)
  ipcMain.on(closeChannel, onClose)

  return function unregister() {
    ipcMain.removeHandler(requestLlmChannel)
    ipcMain.removeHandler(getLlmConfigChannel)
    ipcMain.off(closeChannel, onClose)
  }
}
