import minimist from 'minimist'
import fs from 'node:fs'
import { app } from 'electron'
import type { MessageBoxParams } from './window'
import { listenStdinFocus } from '../../utils/listen-stdin-focus'

/**
 * 独立 messageBox 助手入口：由 `main/index.ts` 的 `--mode=messageBox` 分支分发调用。
 *
 * 参数通过 --param-file 或 --params-json 传入（前者优先，由守护进程写临时文件）。
 * 窗口关闭后进程退出——UI 进程是一次性的。
 */
export function runMessageBoxStandalone() {
  const isUiDev = process.env.NODE_ENV === 'development'
  const commandlineArgs = minimist(isUiDev ? process.argv.slice(2) : process.argv.slice(1))
  console.log('messageBox standalone argv:', commandlineArgs)

  // 解析原始参数
  let rawParams: Record<string, unknown>
  if (commandlineArgs['param-file']) {
    const raw = fs.readFileSync(String(commandlineArgs['param-file']), 'utf-8')
    rawParams = JSON.parse(raw)
  } else if (commandlineArgs['params-json']) {
    rawParams = JSON.parse(String(commandlineArgs['params-json']))
  } else {
    rawParams = { type: 'info', message: '消息框（测试）' }
  }

  // 类型收窄
  const rawAutoSelectMs = Number(rawParams.autoSelectMs)
  const params: MessageBoxParams = {
    type: rawParams.type as MessageBoxParams['type'],
    message: String(rawParams.message ?? ''),
    detail: rawParams.detail != null ? String(rawParams.detail) : undefined,
    buttons: Array.isArray(rawParams.buttons) ? (rawParams.buttons as string[]) : undefined,
    autoSelectMs:
      Number.isFinite(rawAutoSelectMs) && rawAutoSelectMs > 0 ? rawAutoSelectMs : undefined
  }

  app.whenReady().then(async () => {
    const { createMessageBoxWindow, messageBoxWindow } = await import('./window')
    createMessageBoxWindow(params)
    // 6.3 跨进程 focus：daemon 同 mode 重启动时发 stdin 信号
    listenStdinFocus(() => {
      messageBoxWindow?.show()
      messageBoxWindow?.focus()
    })
  })
}
