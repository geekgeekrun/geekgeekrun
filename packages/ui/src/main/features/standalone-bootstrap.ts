import { app } from 'electron'
import { UI_ASSISTANT_MODES } from '@geekgeekrun/protocol/ui-modes.mjs'
import initPublicIpc from '../utils/initPublicIpc'

/**
 * 独立助手模式（`--mode=<assistant>`）的进程级引导。
 *
 * 独立模式下进程里只有这一个助手窗口，没有设置窗流程，于是**凡是设置窗流程顺带
 * 装配好的东西，这里都得自己装**。此前漏的就是公共 IPC：
 * `initPublicIpc()` 只在 `OPEN_SETTING_WINDOW` 里调过一次，独立进程里压根没注册，
 * 于是 cookie 助手点「确定」时 `invoke('write-storage-file')` 直接 reject
 * （No handler registered），而 `handleSubmit` 的 await 一抛就没了下文——
 * 既不保存、也不提示、也不关窗。浏览器助手与 LLM 配置助手同样依赖公共 IPC。
 *
 * 放在这里而不是各个 standalone 入口里，是为了让它**跟着 `UI_ASSISTANT_MODES` 走**：
 * 将来新增一个助手模式，不必记得再抄一遍这两件事。
 */
export const STANDALONE_MODES: ReadonlySet<string> = new Set<string>(UI_ASSISTANT_MODES)

export function isStandaloneMode(runMode: unknown): boolean {
  return typeof runMode === 'string' && STANDALONE_MODES.has(runMode)
}

/**
 * 若当前是独立助手模式，完成两件进程级准备：
 * 1. 注册公共 IPC（渲染层各页面共用的那一组通道）；
 * 2. 所有窗口关闭后退出进程——否则独立进程会挂住不走。
 *
 * @returns 是否确实按独立模式做了引导
 */
export function prepareStandaloneProcess(runMode: unknown): boolean {
  if (!isStandaloneMode(runMode)) {
    return false
  }
  initPublicIpc()
  app.on('window-all-closed', () => {
    app.quit()
  })
  return true
}
