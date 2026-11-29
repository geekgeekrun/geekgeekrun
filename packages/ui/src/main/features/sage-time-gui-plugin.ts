import { sendToDaemon } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'
import { getSageTimeState } from '@geekgeekrun/geek-auto-start-chat-with-boss/sage-time.mjs'
import { SAGE_TIME_STATE_MESSAGE_TYPE } from '../../common/enums/sage-time'
import type { SageTimeState } from '../../common/enums/sage-time'

/**
 * 把摸鱼模式的运行状态同步给界面，并响应界面的「立即结束」。
 *
 * - 启动时先推一次计数状态：界面在任务一开始就知道摸鱼模式是否启用、
 *   以及距离触发还差多少次请求（未启用时什么都不推，界面据此不展示）。
 * - 每次计数/进入/退出都推最新状态；进入时带 `sageTimeEndAt`（绝对时间戳），
 *   界面自己按秒倒计时，不需要 worker 每秒推送。
 * - 摸鱼期间 worker 每秒问一次守护进程「用户点立即结束了吗」；界面把点击
 *   转成守护进程上的一个标记，worker 轮询到后提前结束本次暂停。
 *
 * 这是纯界面同步逻辑：所有失败都只影响「界面上的提示」，不能影响任务本身。
 */
export default class SageTimeGuiPlugin {
  private readonly workerId = process.env.GEEKGEEKRUND_WORKER_ID

  private sendState(state: SageTimeState): void {
    if (!this.workerId) {
      return
    }
    sendToDaemon({
      type: 'worker-to-gui-message',
      workerId: this.workerId,
      data: {
        type: SAGE_TIME_STATE_MESSAGE_TYPE,
        state
      }
    })
  }

  apply(hooks: {
    sageTimeProgress?: { tap: (name: string, fn: (state: SageTimeState) => void) => void }
    sageTimeEnter?: { tap: (name: string, fn: (state: SageTimeState) => void) => void }
    sageTimeExit?: { tap: (name: string, fn: (state: SageTimeState) => void) => void }
    sageTimeSkipCheck?: {
      tap: (name: string, fn: (args: unknown) => Promise<boolean> | boolean) => void
    }
  }): void {
    // 未启用摸鱼模式时一条也不推——界面据此完全不展示摸鱼信息。
    if (getSageTimeState().enabled) {
      this.sendState(
        getSageTimeState({
          phase: 'counting',
          sageTimeEndAt: null
        }) as SageTimeState
      )
    }

    hooks.sageTimeProgress?.tap('SageTimeGuiPlugin', (state) => {
      this.sendState(state)
    })

    hooks.sageTimeEnter?.tap('SageTimeGuiPlugin', (state) => {
      this.sendState(state)
    })

    hooks.sageTimeExit?.tap('SageTimeGuiPlugin', (state) => {
      // 退出后按清零后的计数呈现。GtagPlugin 拿到的仍是触发时的原始次数，
      // 这里只改发给界面的这一份。
      this.sendState({
        ...state,
        phase: 'counting',
        recordedOpCount: 0,
        sageTimeEndAt: null
      })
    })

    hooks.sageTimeSkipCheck?.tap('SageTimeGuiPlugin', async () => {
      try {
        const res = (await sendToDaemon(
          {
            type: 'check-sage-time-skip',
            workerId: this.workerId
          },
          {
            needCallback: true,
            timeout: 5000
          }
        )) as { skipRequested?: unknown } | undefined
        return Boolean(res?.skipRequested)
      } catch {
        // 守护进程暂时不可达：继续等满本次暂停，不中断任务
        return false
      }
    })
  }
}
