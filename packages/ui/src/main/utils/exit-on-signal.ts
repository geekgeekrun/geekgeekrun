/**
 * worker 被信号终止时的退出方式。
 *
 * 产品口径（用户拍板）：**退出码为 0 才算正常退出；只要不是 0——包括没有退出码
 * （被信号杀死时为 null）——一律算异常。**
 *
 * 要让这条口径成立，worker 被杀死时就**不能**以 0 退出。可实测 Electron 主进程对
 * 终止类信号的默认行为是：
 *
 * ```
 * SIGTERM → exit code=0      ← 系统任务管理器的「退出」、kill <pid>
 * SIGINT  → exit code=0
 * SIGHUP  → exit code=0
 * SIGQUIT → exit code=null signal=SIGQUIT   （本来就是异常，不用管）
 * SIGKILL → exit code=null signal=SIGKILL   （本来就是异常，不用管）
 * ```
 *
 * 前三个都走 Chromium 的优雅关闭并以 0 退出——**即使没有任何处理函数**。于是从退出码上看，
 * 「被杀死」与「正常跑完」完全一样，守护进程会把它记成正常退出、不重启。
 * 光删掉处理函数不解决问题，只能由 worker 自己在处理函数里主动以非 0 退出。
 *
 * 退出码取 shell 的约定：128 + 信号编号（SIGHUP=1、SIGINT=2、SIGTERM=15）。
 *
 * 这**不会**影响守护进程自己下发的停止：那条路径在发 SIGTERM 之前就已把 taskId 记入
 * 「用户停止」，退出原因由它决定，与退出码无关（见
 * `daemon/src/tasks/task-exit-restart.integration.test.ts`）。
 */

/** 128 + 信号编号 */
export const SIGNAL_EXIT_CODES = Object.freeze({
  SIGHUP: 129,
  SIGINT: 130,
  SIGTERM: 143
} as const)

export function installSignalExit(): void {
  for (const [signal, exitCode] of Object.entries(SIGNAL_EXIT_CODES)) {
    process.on(signal as NodeJS.Signals, () => {
      console.log(`收到${signal}信号，正在退出`)
      process.exit(exitCode)
    })
  }
}
