/**
 * 任务进程「不是自己决定退出」时，不要以 0 退出。
 *
 * 产品口径：**退出码为 0 才算正常；非 0（含没有退出码）一律异常。**
 *
 * 要让它成立，有一个 Electron 特有的坑：主进程收到 SIGTERM / SIGINT / SIGHUP 时，
 * **即使没有任何处理函数**，也会走 Chromium 的优雅关闭并以退出码 **0** 退出（实测）。
 * 于是从退出码上看，「被杀死」与「正常跑完」完全一样。（普通 Node 进程没有这个问题：
 * 被信号杀死时退出码是 null，本来就是异常。）
 *
 * ## 为什么挂在 `before-quit` 上，而不是认信号
 *
 * 实测过的几条路：
 *
 * | 做法 | 结果 |
 * |---|---|
 * | `process.on('exit')` 里改 `process.exitCode = 1` | 无效，仍是 0 |
 * | `app.on('will-quit')` 里改 `process.exitCode` | 无效，仍是 0 |
 * | 逐个注册 SIGTERM/SIGINT/SIGHUP 处理函数再 `process.exit(128+n)` | 有效，但要认信号，漏一个信号就漏一个口子 |
 * | **`app.on('before-quit', () => app.exit(1))`** | **有效，且不认信号** |
 *
 * 信号触发的优雅关闭都会经过 `before-quit`；而任务**自己**决定结束（`process.exit(n)`、
 * `exitWithReason`）不经过它——`process.exit` 不触发 `app` 的任何退出事件。
 * 所以走到 `before-quit` 的，一定是「有人让 Electron 去退出」而不是任务自己的决定：
 * 信号、系统关机或注销……都算异常，用不着知道具体是哪一种。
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
 * 与退出码无关（见 `daemon/src/tasks/task-exit-restart.integration.test.ts`）。
 */

/** 非 0 即可。取 1 是 `exitWithReason` 对失败的约定码 */
export const UNEXPECTED_QUIT_EXIT_CODE = 1

/** 只用到 Electron `app` 的这两个方法，便于测试时换成替身 */
export interface QuitGuardApp {
  on(event: 'before-quit', listener: () => void): unknown
  exit(exitCode?: number): void
}

/**
 * 若本进程是守护进程派生的任务，就装上守卫。
 *
 * 靠 `GEEKGEEKRUND_WORKER_ID`（守护进程注入）自选，不枚举 mode——新增任务类型时不必记得再加一条。
 * 界面、独立助手进程**不**装：它们本来就靠关窗 / `app.quit()` 正常退出，那是预期内的 0。
 *
 * @returns 是否装上了
 */
export function installUnexpectedQuitGuard(
  app: QuitGuardApp,
  env: Record<string, string | undefined> = process.env
): boolean {
  const workerId = env.GEEKGEEKRUND_WORKER_ID
  if (typeof workerId !== 'string' || workerId === '') {
    return false
  }
  app.on('before-quit', () => {
    app.exit(UNEXPECTED_QUIT_EXIT_CODE)
  })
  return true
}
