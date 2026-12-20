/**
 * 崩溃循环熔断的判据。
 *
 * 背景：守护进程对「可重启」的退出固定 2 秒后重拉、不做退避（用户拍板，见
 * `task-manager.service.ts` 里重启处的注释）。这在偶发故障下是对的，但遇到
 * **确定性故障**（profile 损坏、选择器整体失效、浏览器起不来但进程能起）时，
 * 一夜会重启上万次，而且用户看到的始终是「任务在运行」。
 *
 * 判据刻意不看累计的 `restartCount`：它是「这一天重启了几次」，从来不归零，
 * 拿它做阈值会把正常的长跑任务误判成崩溃循环。这里看的是**运行时长**：
 *
 *   - 一次运行 **不足 60 秒** → 说明它「起来就死」，计入短命窗口；
 *   - 一次运行 **满 60 秒** → 已经进入业务循环，视为健康，窗口清零；
 *   - 短命运行在 **10 分钟**内累计到 **10 次** → 熔断。
 *
 * 阈值取 10 次/10 分钟：低于这个量级更像偶发网络抖动（单次不计入终止）；
 * 达到这个量级意味着平均每分钟死一次，只有确定性故障才会这样。
 *
 * 本模块是纯函数，时间由调用方传入——测试不依赖真实时钟。
 */

/** 运行时长低于该值算「短命」：起来就死 */
export const SHORT_RUN_MS = 60_000

/** 判定窗口 */
export const BREAKER_WINDOW_MS = 10 * 60_000

/** 窗口内短命运行达到该次数即熔断 */
export const BREAKER_THRESHOLD = 10

/**
 * 记录一次运行结束，返回更新后的「短命运行时间戳」列表（毫秒时间戳，升序）。
 *
 * - 健康运行（时长 ≥ `SHORT_RUN_MS`）→ 返回空数组，即清零；
 * - 短命运行 → 追加本次时间戳，并剔除窗口外的旧记录。
 *
 * @param recentShortRuns 上一次返回的列表（只读，不修改入参）
 * @param exitAt 本次运行结束的时刻
 * @param runDurationMs 本次运行时长
 */
export function recordRunOutcome(
  recentShortRuns: readonly number[],
  exitAt: number,
  runDurationMs: number
): number[] {
  if (runDurationMs >= SHORT_RUN_MS) {
    return []
  }
  const windowStart = exitAt - BREAKER_WINDOW_MS
  const kept = recentShortRuns.filter((t) => t > windowStart)
  kept.push(exitAt)
  return kept
}

/** 窗口内的短命运行是否已达到熔断阈值 */
export function shouldTripRestartLimit(recentShortRuns: readonly number[], now: number): boolean {
  const windowStart = now - BREAKER_WINDOW_MS
  let count = 0
  for (const t of recentShortRuns) {
    if (t > windowStart) count += 1
  }
  return count >= BREAKER_THRESHOLD
}
