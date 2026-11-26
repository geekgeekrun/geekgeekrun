/**
 * 空转追踪：连续多轮没有新开聊/标记时，提示**一次**并放慢重扫。
 *
 * 为什么要放慢而不是退出：BOSS 会陆续推送新职位，「挂一整晚碰机会」本身就意味着
 * 长时间没有产出。退出会丢掉后半夜的新职位；不停提示又会变成噪音。
 *
 * 判定口径：一轮 = 遍历完全部职位来源。这一轮里只要发生过一次开聊或「标记不合适」，
 * 就算有产出，计数与「已通知」标记都清零。
 */

/** 连续多少轮没有产出算「空转」 */
export const IDLE_ROUNDS_THRESHOLD = 3

/** 空转后整轮之间的等待时长 */
export const IDLE_DELAY_MS = 5 * 60 * 1000

/** 默认等待区间（与主循环原先的 20–50 秒一致），供调用方在未空转时使用 */
export const DEFAULT_TRAVERSAL_DELAY_RANGE_MS = [20_000, 50_000] as const

export interface TraversalOutcome {
  /** 有值时覆盖本轮的等待时长 */
  delayMs?: number
  /** 有值时表示需要发一次空转提示（同一周期只给一次） */
  notice?: string
}

export class IdleTracker {
  private idleRounds = 0
  private notified = false

  /** 本轮出现了新的开聊或标记不合适 */
  onAction(): void {
    this.idleRounds = 0
    this.notified = false
  }

  /** 一轮遍历结束，给出本轮的等待时长与（至多一次）提示 */
  onTraversalComplete(): TraversalOutcome {
    this.idleRounds += 1
    if (this.idleRounds < IDLE_ROUNDS_THRESHOLD) return {}

    if (!this.notified) {
      this.notified = true
      return {
        delayMs: IDLE_DELAY_MS,
        notice: `连续 ${IDLE_ROUNDS_THRESHOLD} 轮没有新的可开聊职位，任务继续运行（重扫间隔已放慢到 5 分钟）`
      }
    }

    return { delayMs: IDLE_DELAY_MS }
  }

  /** 诊断用：当前连续空转轮数 */
  get idleRoundCount(): number {
    return this.idleRounds
  }
}
