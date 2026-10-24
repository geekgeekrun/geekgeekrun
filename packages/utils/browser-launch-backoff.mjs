import { sleep as defaultSleep } from './sleep.mjs'

/**
 * 浏览器进程**起不来**时的重试退避。
 *
 * 只有这一层有退避：浏览器 `launch` 连续失败时按指数拉长间隔，耗尽后放弃并让任务以
 * 明确的退出原因结束。**守护进程侧的 worker 重启不退避**（那是 `RestartPolicy` 的事，
 * 本次刻意不动它）——否则同一个故障会被两级各退避一次，行为难以解释。
 *
 * ## 为什么需要它
 *
 * 旧行为是 `while (true)` 里固定睡 5 秒。浏览器配置成一个「存在、可执行、但不是浏览器」
 * 的文件（例如 TextEdit）时，`puppeteer.launch` 每次都会秒失败，于是：
 *
 * - 每 5 秒起一次进程、写一次同一条错误日志，**永不停止**（2026-10-24 实测跑了一小时以上）；
 * - 每尝试一次就 `mkdtemp` 一个 profile 目录，**从不回收**（当天累计 1498 个、848MB）；
 * - 进程一直活着、心跳照发，守护进程的熔断器（只在进程退出时判定）完全没有机会介入。
 *
 * ## 参数怎么定的
 *
 * - `baseMs = 5s`：沿用原来的 `MAIN_BOSSGEEKGO_RERUN_INTERVAL` 默认值——不是新拍的数字，
 *   是「原来每 5 秒试一次」的直接延续，第一次重试的等待与改动前完全一致。
 * - `factor = 2`、`maxDelayMs = 60s`：5 → 10 → 20 → 40 → 60。封顶 60s 是因为再长下去，
 *   一次偶发的系统抖动（内存压力、被别的进程抢了启动窗口）就要等好几分钟才能恢复。
 * - `maxAttempts = 6`：**总共尝试 6 次**（5 次等待，合计 135 秒）。再少（3 次、约 35 秒）
 *   盖不住「系统刚好在忙」的短时故障；再多，用户已经盯着一个不动的界面两分多钟了。
 *   135 秒也足够跨过一次常见的瞬时故障，又不至于让人以为程序挂了。
 *
 * 耗尽的含义是「这不是抖动，是这个配置根本起不来」——所以退避**不无限续**，
 * 交给一次明确的失败上报，让用户看见原因，而不是让它安静地转一晚上。
 */

/** 默认参数。改动前先读上面那段「为什么是这些数」。 */
export const BROWSER_LAUNCH_RETRY_DEFAULTS = Object.freeze({
  baseMs: 5000,
  factor: 2,
  maxDelayMs: 60_000,
  maxAttempts: 6
})

/**
 * 基准间隔的覆盖入口。
 *
 * 存在的唯一理由是**验收测试**：默认 6 次要跑两分多钟（135 秒），压到 500ms 只要 15.5 秒
 * （0.5 / 1 / 2 / 4 / 8，5 次等待）。因子与封顶不开放覆盖——测试要验的正是递增与封顶的形状。
 */
export const BROWSER_LAUNCH_RETRY_BASE_ENV = 'GEEKGEEKRUND_BROWSER_LAUNCH_RETRY_BASE_MS'

/**
 * 浏览器连续启动失败、重试耗尽。
 *
 * 它**不是**一个普通的 Error：`code` 直接就是协议里的退出原因 code，
 * worker 的 catch 据此 `exitWithReason('BROWSER_LAUNCH_FAILED')`，不必再靠字符串匹配。
 */
export class BrowserLaunchFailedError extends Error {
  constructor({ attempts, maxAttempts, lastError }) {
    super('BROWSER_LAUNCH_FAILED')
    this.name = 'BrowserLaunchFailedError'
    /** 协议里的退出原因 code，worker 的 catch 直接认这个 */
    this.code = 'BROWSER_LAUNCH_FAILED'
    /** 一共试了几次、上限多少、最后一次错在哪——写进退出报告的 detail */
    this.detail = {
      attempts,
      maxAttempts,
      lastError: lastError instanceof Error ? lastError.message : String(lastError ?? '')
    }
    // 保留原始错误，排障时还能看到栈
    this.cause = lastError
  }
}

/**
 * 退避用尽后，用户在征询弹窗里选择「中止执行」。
 *
 * `code` 直接用协议里那条 `USER_REFUSED_CONTINUE`（不可重启）——
 * 语义上它就是「用户明确不要继续」，与 `BROWSER_LAUNCH_FAILED`（没人问过、
 * 或问不到）区分开：一个是被用户叫停，一个是自动放弃。
 */
export class BrowserLaunchAbortedError extends Error {
  constructor({ attempts, maxAttempts, elapsedMs, lastError }) {
    super('USER_REFUSED_CONTINUE')
    this.name = 'BrowserLaunchAbortedError'
    this.code = 'USER_REFUSED_CONTINUE'
    this.detail = {
      attempts,
      maxAttempts,
      elapsedMs,
      lastError: lastError instanceof Error ? lastError.message : String(lastError ?? '')
    }
    this.cause = lastError
  }
}

/** 从环境变量解析参数（只覆盖 baseMs）。 */
export function resolveBrowserLaunchRetryOptions(env = process.env) {
  const raw = Number(env?.[BROWSER_LAUNCH_RETRY_BASE_ENV])
  const baseMs = Number.isFinite(raw) && raw > 0 ? raw : BROWSER_LAUNCH_RETRY_DEFAULTS.baseMs
  return { ...BROWSER_LAUNCH_RETRY_DEFAULTS, baseMs }
}

/**
 * 纯计数器：第 N 次失败之后该等多久。
 *
 * 只计数、不 sleep、不看时间——重试循环在 `launchWithBackoff` 里，睡眠函数可注入，
 * 单测因此不必真的等 135 秒。
 */
export function createBrowserLaunchBackoff(options = {}) {
  const { baseMs, factor, maxDelayMs, maxAttempts } = {
    ...BROWSER_LAUNCH_RETRY_DEFAULTS,
    ...options
  }
  let failures = 0
  let startedAt = 0

  return {
    /** 已经失败过几次（= 已经尝试过几次） */
    get attempts() {
      return failures
    },
    get maxAttempts() {
      return maxAttempts
    },
    /** 失败次数已经用满——不再重试 */
    get exhausted() {
      return failures >= maxAttempts
    },
    /**
     * 下一次尝试之前该等多久：`base * factor^(已失败次数-1)`，封顶 `maxDelayMs`。
     * 第 1 次失败后是 base，第 2 次 2×base …… 与「原来固定 5 秒」在第 1 次上完全一致。
     */
    get nextDelayMs() {
      return Math.min(baseMs * Math.pow(factor, Math.max(failures - 1, 0)), maxDelayMs)
    },
    /** 这一轮连续失败从什么时候开始（第一次失败的时刻）；没失败过为 0 */
    get startedAt() {
      return startedAt
    },
    /** 这一轮已经持续了多久——弹窗里「在 xx 秒内重启了 xx 次」用的就是它 */
    get elapsedMs() {
      return startedAt === 0 ? 0 : Date.now() - startedAt
    },
    /** 记一次失败 */
    recordFailure() {
      if (failures === 0) {
        startedAt = Date.now()
      }
      failures += 1
    },
    /** 成功启动一次——计数清零（下一次失败重新从 baseMs 开始） */
    reset() {
      failures = 0
      startedAt = 0
    }
  }
}

/**
 * 启动浏览器，失败按退避重试，耗尽则抛 `BrowserLaunchFailedError`。
 *
 * 成功一次就 `reset()`：退避衡量的是**连续**启动失败，不是这台机器一共失败过几次。
 * （因此「启动成功、跑几秒又崩」不在这里计价——那是运行期故障，不属于本层。）
 *
 * @param {object} params
 * @param {() => Promise<unknown>} params.launch 一次启动尝试；抛错即视为失败
 * @param {ReturnType<typeof createBrowserLaunchBackoff>} params.backoff 计数器
 * @param {(info: { attempt: number, maxAttempts: number, delayMs: number, error: unknown }) => void} [params.onRetry]
 *        每次失败后的回调，用来打日志/通知界面
 * @param {(info: { attempts: number, maxAttempts: number, elapsedMs: number, nextDelayMs: number, error: unknown }) => Promise<'continue'|'abort'>} [params.onExhausted]
 *        次数用尽后的征询：'continue' = 用户选择继续（计数清零、重新来一轮），
 *        'abort' = 用户选择中止（抛 `BrowserLaunchAbortedError`）。
 *        不提供、或回调本身抛错（问不到用户）时抛 `BrowserLaunchFailedError`。
 * @param {(ms: number) => Promise<unknown>} [params.sleep] 可注入，单测用它免去真实等待
 */
export async function launchWithBackoff({
  launch,
  backoff,
  onRetry,
  onExhausted,
  sleep = defaultSleep
}) {
  for (;;) {
    try {
      const result = await launch()
      backoff.reset()
      return result
    } catch (error) {
      backoff.recordFailure()
      // 这次失败把次数用满了：先问一句要不要继续，问不到再按自动放弃处理
      if (backoff.exhausted) {
        const info = {
          attempts: backoff.attempts,
          maxAttempts: backoff.maxAttempts,
          elapsedMs: backoff.elapsedMs,
          nextDelayMs: backoff.nextDelayMs,
          error
        }

        let decision
        if (onExhausted) {
          try {
            decision = await onExhausted(info)
          } catch {
            // 弹窗弹不出来（守护进程不可用等）——没有人应答，不能假装用户同意继续
            decision = undefined
          }
        }

        if (decision === 'continue') {
          // 用户（或倒计时）选择继续：弹窗里的倒计时已经充当了这一轮退避的等待，
          // 这里不再额外 sleep，直接清零重来一轮。
          backoff.reset()
          continue
        }
        if (decision === 'abort') {
          throw new BrowserLaunchAbortedError(info)
        }
        throw new BrowserLaunchFailedError({
          attempts: info.attempts,
          maxAttempts: info.maxAttempts,
          lastError: error
        })
      }
      const delayMs = backoff.nextDelayMs
      onRetry?.({
        attempt: backoff.attempts,
        maxAttempts: backoff.maxAttempts,
        delayMs,
        error
      })
      await sleep(delayMs)
    }
  }
}
