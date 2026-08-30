import minimist from 'minimist'
import { app } from 'electron'
import { listenStdinFocus } from '../../utils/listen-stdin-focus'

/**
 * 独立 LLM 测试助手入口：由 `main/index.ts` 的 `--mode=readNoReplyReminderLlmMock` 分支分发调用。
 *
 * 进程唯一的窗口关闭后，main/index.ts 中的 STANDALONE_MODES 安全网会触发
 * `app.on('window-all-closed', () => app.quit())`，保证进程退出。
 */
export function runReadNoReplyReminderLlmMockStandalone() {
  const isUiDev = process.env.NODE_ENV === 'development'
  const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
  console.log('readNoReplyReminderLlmMock standalone argv:', commandlineArgs)

  app.whenReady().then(async () => {
    const { createReadNoReplyReminderLlmMockWindow, readNoReplyReminderLlmMockWindow } = await import('./window')
    createReadNoReplyReminderLlmMockWindow({ standalone: true })
    // 6.3 跨进程 focus：daemon 同 mode 重启动时发 stdin 信号
    listenStdinFocus(() => {
      readNoReplyReminderLlmMockWindow?.show()
      readNoReplyReminderLlmMockWindow?.focus()
    })
  })
}
