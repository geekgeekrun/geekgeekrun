/**
 * `mainLoop` 抛出的错误 → 进程退出原因的映射。
 *
 * 主循环用 Error message 表达它的几类「业务终态」（登录失效、额度用尽……），
 * worker 的 catch 逐个字符串匹配。这里把「额度用尽」单独抽出来，便于单测钉住
 * ——这条分支以前是「睡一小时再重试」，行为很容易在重构里退化回去。
 */
export type MainLoopTerminalReason = 'DAILY_QUOTA_EXHAUSTED'

/** 额度用尽 → 终态退出原因；其它错误返回 null，交回原有分支处理 */
export function resolveMainLoopTerminalReason(
  message: string
): MainLoopTerminalReason | null {
  if (message.includes('STARTUP_CHAT_ERROR_DUE_TO_TODAY_CHANCE_HAS_USED_OUT')) {
    return 'DAILY_QUOTA_EXHAUSTED'
  }
  return null
}
