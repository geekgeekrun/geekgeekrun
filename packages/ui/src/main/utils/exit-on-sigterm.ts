/**
 * worker 收到 SIGTERM 时的退出方式。
 *
 * 为什么必须是**非 0**：实测 Electron 主进程收到 SIGTERM 时，即使没有任何处理函数，
 * 也会走 Chromium 的优雅关闭并以退出码 **0** 退出（对一个空的 Electron 进程
 * `kill -TERM`，得到 exit code=0 signal=null）。于是从退出码上看，
 * 「被杀死」与「正常跑完」**完全一样**。而守护进程把未上报的退出码 0 记作「正常退出」、
 * 不重启——用户从系统任务管理器结束 worker 进程，就被记成了正常退出。
 *
 * 能把两者分开的只有退出码本身，所以 worker 在 SIGTERM 里主动以 143 退出：
 * 143 = 128 + 15（SIGTERM），是 shell 里「被 SIGTERM 终止」的约定退出码。
 * 守护进程对它的结论是「未上报的异常退出」，可重启。
 *
 * 这**不会**影响守护进程自己下发的停止：那条路径在发 SIGTERM 之前就已把 taskId 记入
 * 「用户停止」，退出原因由它决定，与退出码无关（见
 * `daemon/src/tasks/task-exit-restart.integration.test.ts`）。
 *
 * 目前只处理 SIGTERM——系统任务管理器的「退出」发的就是它，也是唯一实测过的信号。
 * SIGINT / SIGHUP 在 Electron 里的退出行为没有核实过，没有顺手一并改。
 */

/** 128 + SIGTERM(15) */
export const SIGTERM_EXIT_CODE = 143

export function installSigtermExit(): void {
  process.on('SIGTERM', () => {
    console.log('收到SIGTERM信号，正在退出')
    process.exit(SIGTERM_EXIT_CODE)
  })
}
