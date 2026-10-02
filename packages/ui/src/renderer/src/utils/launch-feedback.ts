/**
 * 「点了开始，然后呢」——启动任务之后给用户的反馈。
 *
 * 两个页面（自动开聊、已读不回催单）此前各写一遍，且都漏了同样两件事：
 *
 * 1. **已有任务在跑时什么也没启动**，`isAlreadyRunning` 在主进程那层就被丢掉了，
 *    界面照旧弹出「正在运行中」的遮罩、步骤停在第一步——看上去就是卡死。
 * 2. **启动失败只进 console**，遮罩仍停在「正在运行中」。于是任何一种失败
 *    （守护进程不可达、spawn 失败、建运行记录失败）都表现为同一个画面。
 *
 * 这里只负责**判定该说什么**，不碰 UI；两个页面共用一份，免得再次各自漂移。
 */

/** 核心组件损坏的标记——命中时调用方应跳转到修复流程，而不是只弹一句错误 */
export const CORRUPT_RUNTIME_MARKER = 'NEED_TO_CHECK_RUNTIME_DEPENDENCIES'

export interface LaunchFailure {
  /** 是否为「核心组件损坏」，调用方据此决定是否走修复流程 */
  isCorrupt: boolean
  /** 面向用户的一句话 */
  message: string
}

/**
 * 把启动过程抛出的任意东西归一为「该怎么告诉用户」。
 *
 * 之所以要容忍非 Error：IPC 跨进程回来的拒绝值未必是 Error 实例，
 * 而「拿不到 message 就什么都不说」正是此前那个静默失败的来源。
 */
export function classifyLaunchError(err: unknown): LaunchFailure {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err == null
          ? ''
          : (() => {
              try {
                return JSON.stringify(err)
              } catch {
                return String(err)
              }
            })()

  if (raw.includes(CORRUPT_RUNTIME_MARKER)) {
    return { isCorrupt: true, message: '核心组件损坏，正在尝试修复' }
  }
  return {
    isCorrupt: false,
    // 兜底文案不能是空字符串——「启动失败：」后面什么都没有等于没说
    message: `启动失败：${raw || '未知错误'}`
  }
}

/** 已有同名任务在运行时的提示。`taskLabel` 如「求职」「催单」 */
export function alreadyRunningMessage(taskLabel: string): string {
  return `已有一个${taskLabel}任务在运行，本次未重新启动。下方显示的是它的进度；如需重来，请先「结束任务」`
}
