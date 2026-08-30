import minimist from 'minimist'
import fs from 'node:fs'
import { app } from 'electron'

/**
 * 独立浏览器助手入口：由 `main/index.ts` 的 `--mode=browserAssistant` 分支分发调用。
 *
 * 可选参数：{ autoFind?: boolean } 由守护进程通过 --param-file 传入。
 * 窗口关闭后，main/index.ts 中的 STANDALONE_MODES 安全网会触发
 * `app.on('window-all-closed', () => app.quit())`，保证进程退出。
 */
export function runBrowserAssistantStandalone() {
  const isUiDev = process.env.NODE_ENV === 'development'
  const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
  console.log('browserAssistant standalone argv:', commandlineArgs)

  let autoFind = false
  if (commandlineArgs['param-file']) {
    const raw = fs.readFileSync(String(commandlineArgs['param-file']), 'utf-8')
    const params = JSON.parse(raw) as { autoFind?: boolean }
    autoFind = !!params.autoFind
  }

  app.whenReady().then(async () => {
    const { createBrowserAssistantWindow } = await import('./window')
    createBrowserAssistantWindow({ standalone: true }, { autoFind })
  })
}
