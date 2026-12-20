/**
 * 界面模式（`--mode=<name>`）的**共享**清单。
 *
 * 两边都要用同一份：
 *  - 界面进程入口（`ui/src/main/index.ts`）据此分发、并决定「窗口全关即退出」的安全网；
 *  - 守护进程的界面请求端点据此**校验入参**。
 *
 * 为什么要校验：`main/index.ts` 的 `switch (runMode)` 有一个 `default` 分支，
 * 它会打开**设置主窗**。所以一个拼错的 mode 不会报错，而是悄悄开出一个完全不相干
 * 的窗口；又因为界面请求端点按设计**不设固定超时**（挂起到界面进程结束为止），
 * 调用方会就此永远挂着——这违反 `daemon-service`「界面请求端点」里
 * 「MUST NOT 无限挂起」那一条。
 */

/** 可由守护进程代为派生的助手界面模式 */
export const UI_ASSISTANT_MODES = Object.freeze([
  'messageBox',
  'cookieAssistant',
  'browserAssistant',
  'llmConfig',
  'resumeEditor',
  'readNoReplyReminderLlmMock'
])

/** 是否为合法的助手界面模式 */
export function isUiAssistantMode(mode) {
  return typeof mode === 'string' && UI_ASSISTANT_MODES.includes(mode)
}
