import { reportExitReason } from '@geekgeekrun/utils/exit-report.mjs'

/**
 * 任务进程「不是自己决定退出」时：**先上报退出原因，再以非 0 退出**。
 *
 * 两件事缺一不可：
 *
 * 1. **以非 0 退出。** 产品口径：退出码为 0 才算正常，非 0（含没有退出码）一律异常。
 *    Electron 主进程收到 SIGTERM / SIGINT / SIGHUP 时，**即使没有任何处理函数**，也会走
 *    Chromium 的优雅关闭并以 **0** 退出（实测）——从退出码上看，「被杀死」与「正常跑完」
 *    完全一样。（普通 Node 进程被信号杀死时退出码是 null，本来就是异常。）
 * 2. **退出前先上报原因。** 规范（`daemon-service`「退出原因上报与合成」）要求任务在自行退出前
 *    MUST 先上报，收到确认再退出，确认超时则直接退出、接受守护进程的合成结论。
 *    首版守卫直接 `app.exit(1)`，没有上报——违反了这条。
 *
 * ## 为什么挂在 `before-quit` 上，而不是认信号
 *
 * | 做法 | 结果 |
 * |---|---|
 * | `process.on('exit')` 里改 `process.exitCode = 1` | 无效，仍是 0 |
 * | `app.on('will-quit')` 里改 `process.exitCode` | 无效，仍是 0 |
 * | 逐个注册 SIGTERM/SIGINT/SIGHUP 处理函数 | 有效，但要认信号，漏一个就漏一个口子 |
 * | **`before-quit`：`preventDefault` → 上报 → `app.exit(1)`** | **有效，且不认信号** |
 *
 * 信号触发的优雅关闭都会经过 `before-quit`；而任务**自己**决定结束（`process.exit(n)`、
 * `exitWithReason`）不经过它——`process.exit` 不触发 `app` 的任何退出事件。
 * 所以走到 `before-quit` 的，一定是「有人让 Electron 去退出」而不是任务自己的决定：
 * 信号、系统关机或注销……都算，用不着知道具体是哪一种。
 *
 * ## 为什么要 `preventDefault`
 *
 * 上报是异步的（一次 HTTP 请求，带超时）。不推迟，Electron 在 `before-quit` 返回后就会继续退出，
 * 请求来不及发完。实测 `preventDefault` 能把信号触发的退出推迟到异步工作完成，
 * 之后 `app.exit(1)` 把退出码改成 1。
 *
 * **重复触发也必须 `preventDefault`**（比如上报期间又来一个信号）：放行它，
 * Electron 就会在我们 `app.exit(1)` 之前以 0 退出。（实测里短时间内连发多个信号，
 * 进程会被后到的信号直接杀死——退出码为 null，仍是异常；此时上报可能没发完，
 * 守护进程会合成「未上报崩溃」，同样可重启，规范允许。）
 *
 * ## 为什么放在入口，而不是 worker 流程里
 *
 * `app` 要从 electron 取，而 worker 流程是被 `verify:worker-clean` 守着、不许 import
 * electron 的（P5 的不变式：worker 是纯 Node 脚本）。入口 `main/index.ts` 本来就在
 * Electron 里，装在这里不破坏那条不变式。
 *
 * ## 不影响守护进程下发的停止
 *
 * 守护进程在发 SIGTERM 之前就已把 taskId 记入「用户停止」，退出原因由它决定，
 * 压过任务的任何上报，与退出码无关（见
 * `daemon/src/tasks/task-exit-restart.integration.test.ts`）。
 * 守护进程自己写下的结论（如判定失去响应的 `TASK_UNRESPONSIVE`）也不会被这里的上报覆盖——
 * 受理端点以首次上报为准。
 */

/** 上报的原因：不是任务自己的决定，被外部终止。不认具体信号，只陈述这个事实 */
export const UNEXPECTED_QUIT_REASON = 'TERMINATED_EXTERNALLY'

/** 只用到 Electron `app` 的这两个方法，便于测试时换成替身 */
export interface QuitGuardApp {
  on(event: 'before-quit', listener: (event: { preventDefault: () => void }) => void): unknown
  exit(exitCode?: number): void
}

export interface QuitGuardOptions {
  env?: Record<string, string | undefined>
  /**
   * 上报并**等待确认**，失败一律返回 false、绝不抛出（`reportExitReason` 的契约）。
   * 默认就是 `reportExitReason`；这里单独暴露只为了测试。
   */
  report?: (code: string) => Promise<boolean>
}

/**
 * 若本进程是守护进程派生的任务，就装上守卫。
 *
 * 靠 `GEEKGEEKRUND_WORKER_ID`（守护进程注入）自选，不枚举 mode——新增任务类型时不必记得再加一条。
 * 界面、独立助手进程**不**装：它们本来就靠关窗 / `app.quit()` 正常退出，那是预期内的 0。
 *
 * @returns 是否装上了
 */
export function installUnexpectedQuitGuard(app: QuitGuardApp, options: QuitGuardOptions = {}): boolean {
  const env = options.env ?? process.env
  const workerId = env.GEEKGEEKRUND_WORKER_ID
  if (typeof workerId !== 'string' || workerId === '') {
    return false
  }

  /**
   * 默认走 `reportExitReason`——与其它「先上报再退出」的路径（找不到浏览器、登录失效……）
   * 同一条通路：带 3s 超时的请求—响应，失败一律返回 false、绝不抛出。
   * 退出这半由下面的 `finally` 负责，所以这里只取上报，不用 `exitWithReason`。
   */
  const report = options.report ?? ((code: string) => reportExitReason({ code }))

  let handling = false
  app.on('before-quit', (event) => {
    // 无论第几次触发都要推迟：放行任何一次，Electron 都会在我们 app.exit(1) 之前以 0 退出
    event.preventDefault()
    if (handling) {
      return
    }
    handling = true
    void (async () => {
      try {
        await report(UNEXPECTED_QUIT_REASON)
      } catch {
        // 说不出原因也得退——上报失败由守护进程合成「未上报崩溃」，同样可重启
      } finally {
        app.exit(1)
      }
    })()
  })
  return true
}
