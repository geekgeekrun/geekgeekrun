import { sleep } from '@geekgeekrun/utils/sleep.mjs'
import { daemonEE } from '../flow/OPEN_SETTING_WINDOW/connect-to-daemon'

const PARENT_PROBE_INTERVAL_MS = 1000

export interface KillSelfOptions {
  /** 自杀前的收尾（关掉本任务派生的浏览器）。抛错不阻断退出。 */
  onBeforeExit?: () => void | Promise<void>
}

/**
 * 任务的失联自愈：与守护进程失去联系时自行退出。
 *
 * 主判据是**与守护进程的连接断开**，而不是「父进程还在不在」：
 *  - 更快：事件驱动，不是每秒轮询一次才发现；
 *  - 更准：父进程存活与守护进程可达不是同一件事（中间可能隔着别的进程），
 *    ppid 只看得到直接父亲。
 *
 * ppid 轮询**保留为兜底**而非主路径——存在一个窗口：任务已派生、与守护进程的
 * 连接尚未建立，此时连接判据无从生效，而 ppid 判据可用。两者互补，成本也低。
 *
 * 这是进程组清理之外的第二道保障：守护进程被强杀时没有人来执行清理，
 * 任务只能自己了断。
 */
export default function attachListenerForKillSelfOnParentExited(options: KillSelfOptions = {}) {
  const { onBeforeExit } = options
  let exiting = false

  async function exitSelf(reason: string) {
    if (exiting) {
      return
    }
    exiting = true
    console.log(`[kill-self] 与守护进程失联（${reason}），任务自行退出`)
    try {
      await onBeforeExit?.()
    } catch (err) {
      // 收尾失败不能阻断退出 —— 留一个连不上守护进程的孤儿更糟
      console.error('[kill-self] 退出前收尾失败:', err)
    }
    process.exit(0)
  }

  // 主判据：与守护进程的连接断开
  daemonEE.once('close', () => {
    void exitSelf('连接已关闭')
  })

  // 兜底：连接尚未建立的窗口期内，父进程消失同样意味着失联
  const parentPID = process.ppid
  async function periodCheckParentProcess() {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (exiting) {
        return
      }
      try {
        // 信号 0 只探活、不终止
        process.kill(parentPID, 0)
      } catch {
        void exitSelf('父进程已不存在')
        return
      }
      await sleep(PARENT_PROBE_INTERVAL_MS)
    }
  }
  void periodCheckParentProcess()
}
