import minimist from 'minimist'
import { app } from 'electron'

/**
 * 独立简历编辑助手入口：由 `main/index.ts` 的 `--mode=resumeEditor` 分支分发调用。
 *
 * 进程唯一的窗口关闭后，main/index.ts 中的 STANDALONE_MODES 安全网会触发
 * `app.on('window-all-closed', () => app.quit())`，保证进程退出。
 */
export function runResumeEditorStandalone() {
  const isUiDev = process.env.NODE_ENV === 'development'
  const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
  console.log('resumeEditor standalone argv:', commandlineArgs)

  app.whenReady().then(async () => {
    const { createResumeEditorWindow } = await import('./window')
    createResumeEditorWindow({ standalone: true })
  })
}
