import minimist from 'minimist'
import { app } from 'electron'
import { listenStdinFocus } from '../../utils/listen-stdin-focus'

/**
 * 独立 Cookie 助手入口：由 `main/index.ts` 的 `--mode=cookieAssistant` 分支分发调用。
 *
 * Cookie 助手无额外参数需要从 param-file 读取，窗口关闭后根据用户是否保存
 * 决定 `process.exit(0 | 1)`。
 */
export function runCookieAssistantStandalone() {
  const isUiDev = process.env.NODE_ENV === 'development'
  const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
  console.log('cookieAssistant standalone argv:', commandlineArgs)

  app.whenReady().then(async () => {
    const { createCookieAssistantWindow, cookieAssistantWindow } = await import('./window')
    createCookieAssistantWindow({ standalone: true })
    // 6.3 跨进程 focus：daemon 同 mode 重启动时发 stdin 信号
    listenStdinFocus(() => {
      cookieAssistantWindow?.show()
      cookieAssistantWindow?.focus()
    })
  })
}
