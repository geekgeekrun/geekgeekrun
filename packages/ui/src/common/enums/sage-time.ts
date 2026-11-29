/**
 * 摸鱼模式（sage time）的运行状态：worker → 界面。
 *
 * worker 在每次计数、进入/退出摸鱼时经 `worker-to-gui-message` 推送，
 * 守护进程也会把它存进任务的 runtimeStorage，供界面重新挂载后恢复。
 */

export const SAGE_TIME_STATE_MESSAGE_TYPE = 'sage-time-state'

export interface SageTimeState {
  /** 摸鱼模式是否启用；false 时界面不展示任何摸鱼信息 */
  enabled: boolean
  /** 触发摸鱼的请求次数阈值 */
  opTimes: number
  /** 每次摸鱼暂停的分钟数 */
  pauseMinute: number
  /** 当前已累计的请求次数 */
  recordedOpCount: number
  /** 本进程内第几次进入摸鱼 */
  totalEnabledTimes: number
  /**
   * counting：正在累计请求次数
   * saging：处于摸鱼模式
   */
  phase: 'counting' | 'saging'
  /** 本次暂停的总时长（毫秒），saging 时给出 */
  pauseMs?: number
  /** 预计结束摸鱼的绝对时间戳（毫秒），saging 时给出 */
  sageTimeEndAt?: number | null
  /** 用户点击「立即结束」而提前退出本次摸鱼 */
  skipped?: boolean
}
