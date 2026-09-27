/**
 * 反复失败 → 熔断 → 征询用户 → 延迟重启 的状态机。
 *
 * 设计要点（对应 OpenSpec pause-and-confirm-on-restart-loop）：
 *
 *   D1  熔断发生在任务**退出之后**——进程已死，不存在挂起/恢复；
 *       「暂停」=「延迟重启并等回话」，底下没有活进程
 *   D2  两级熔断判据：
 *         - 同因 code 连续 3 次短命退出 → 熔断；
 *         - 异因兜底连续 6 次短命退出 → 熔断（原因轮换时同因计数反复归零）
 *       「相同」只比 code 不比 detail（detail 每次不同）
 *   D3  计数挂 singletonKey 而非 taskId（重启换 taskId，挂它永远数到 1）
 *   D4  短命退出前置：起来不到 10s 就退才计数；跑满 10s 算偶发故障
 *   D5  退避递增 + 超时默认继续：60s → 120s → 240s → ... → 30min 封顶
 *   D6  两条恢复路径：健康运行 5min 清空一切 / 静默 15min 退避回到基准
 *       状态只在内存，守护进程重启即归零
 *   D7  答「继续」后阈值降为 1（再以同因失败一次就熔断），不重置退避
 *
 * 调用姿势：
 *   const policy = new RestartPolicy(singletonKey)
 *   policy.markStarted()
 *   // ...运行...
 *   const decision = policy.onExit({ uptimeMs, reason })
 *   if (decision.shouldBlock) {
 *     // 熔断了 —— 不立刻重启，广播事件、开启应答等待
 *     // 用户应答后：policy.onUserReply('continue' | 'stop')
 *   } else {
 *     // 正常重启路径 —— 原来的 setTimeout(2000) 逻辑继续
 *   }
 */

/**
 * 阈值取值依据（调大调小的代价写在这，避免裸数字）：
 *
 *   SHORT_LIVED_THRESHOLD_MS = 10_000
 *     - 再小：8s 以下就算短命——偶发的首次加载慢、冷启动会被误伤；
 *     - 再大：15s 才算——有些任务确实要十几秒才出第一个失败信号；
 *     - 取 10s 是"能看到第一个失败"与"不等冷启动"之间的平衡点。
 *
 *   SAME_CAUSE_LIMIT = 3
 *     - 再小：2 次就熔断——误报率高（瞬时抖动在网络上几乎必然连续两次）；
 *     - 再大：5 次才熔断——用户看到 5 次重复失败已经够烦躁了。
 *
 *   ANY_CAUSE_LIMIT = 6
 *     - 同因阈值的 2 倍——原因轮换时同因计数反复归零，
 *       异因层在它的 **next multiple** 处兜底，恰好能接住"同因永远到不了 3"的场景。
 *     - 再大：10 次——原因轮换+兜底都 10 次的话，用户的 BOSS 账号早被风控了。
 *
 *   BASE_WAIT_MS = 60_000, MAX_WAIT_MS = 30 * 60_000
 *     - 60s 是"能看到弹窗 → 想清楚 → 点按钮"的最低时间；
 *     - 封顶 30min 是"最坏情况下每半小时才重启一次"的风控兜底。
 *
 *   HEALTHY_RUN_MS = 5 * 60_000
 *     - 5min 够排除冷启动抖动，又不会太久才给用户第一次正反馈。
 *
 *   SILENCE_RESET_MS = 15 * 60_000
 *     - 比健康运行阈值大 3 倍——静默期只恢复退避，不清空计数，
 *       让熔断在之后真正发生时仍能给出"已经失败过 X 次"的准确提示。
 */

export const SHORT_LIVED_THRESHOLD_MS = 10_000
export const SAME_CAUSE_LIMIT = 3
export const ANY_CAUSE_LIMIT = 6
export const BASE_WAIT_MS = 60_000
export const MAX_WAIT_MS = 30 * 60_000
export const HEALTHY_RUN_MS = 5 * 60_000
export const SILENCE_RESET_MS = 15 * 60_000

/** 「相同原因」判定只比 code 不比 detail。 */
function sameCause(a: string, b: string): boolean {
  return a === b
}

export interface RestartPolicyExitInput {
  /** 进程跑了多久就退了（ms）。计时起点是进程启动 —— 不是收到 start 请求。 */
  uptimeMs: number
  /** 退出原因的 code（如 'LOGIN_STATUS_INVALID'）。USER_STOPPED 与 USER_REFUSED_CONTINUE 不计数。 */
  reasonCode: string
  /** 这个原因是否应该自动重启（reason.restartable）。false 的原因直接过，不走熔断计数。 */
  restartable: boolean
  /** 守护进程合成的两个特殊 code——不计入熔断计数： */
  //  - USER_STOPPED：用户主动点停止，意图明确
  //  - USER_REFUSED_CONTINUE：熔断后用户选择停止，这个退出本身就是熔断的结果
}

export interface RestartPolicyDecision {
  /** true = 应阻断正常重启流程（进入熔断等待）。 */
  shouldBlock: boolean
  /** 熔断触发的判据：'same-cause' | 'any-cause' | null（非熔断时） */
  trigger: 'same-cause' | 'any-cause' | null
  /** 这次熔断的等待时长（ms）。非熔断时为 0。 */
  waitMs: number
  /** 累计同因次数（熔断时 ≥ 3）。 */
  sameCauseCount: number
  /** 累计异因次数（熔断时 ≥ 6）。 */
  anyCauseCount: number
  /** 触发熔断的原因 code。 */
  reasonCode: string
}

type ReplyKind = 'continue' | 'stop'

export class RestartPolicy {
  /** 同类任务的身份键——计数挂这上面（重启换 taskId，挂它永远数到 1）。 */
  private readonly singletonKey: string

  // —— 计数 & 退避状态（全内存，守护进程重启即归零）——
  private sameCauseCount = 0
  private anyCauseCount = 0
  private lastCause: string | null = null
  private waitMs = BASE_WAIT_MS
  /** 答「继续」后同因阈值降为 1，下一次同因失败立即熔断。 */
  private sameCauseLimitOverride: number | null = null

  // —— 用于恢复判定的计时点 ——
  private lastActionAt = 0
  private runStartedAt = 0

  constructor(singletonKey: string) {
    this.singletonKey = singletonKey
    this.lastActionAt = Date.now()
  }

  /**
   * 进程已启动 —— 开始跑。**计时起点**：进程 spawn 这一刻，不是收到 start 请求。
   */
  markStarted(): void {
    this.runStartedAt = Date.now()
  }

  /**
   * 进程跑完或半路挂了 —— 根据这次的 uptime 和原因决定是否熔断。
   *
   * 不可重启的原因 / USER_STOPPED / USER_REFUSED_CONTINUE 都不进入计数。
   * 只有「可重启 + 短命退出 + 非合成停止原因」才累积计数。
   */
  onExit(input: RestartPolicyExitInput): RestartPolicyDecision {
    const now = Date.now()

    // —— 恢复路径：健康运行 / 静默期 ——
    // 这两个是每次 exit 都该检查的，不是只有熔断后才检查
    if (this.runStartedAt > 0 && input.uptimeMs >= HEALTHY_RUN_MS) {
      // 跑满 5min 才退出（哪怕之后崩溃），视为"曾经健康"——清空一切
      this.resetAll()
    } else if (this.lastActionAt > 0 && now - this.lastActionAt >= SILENCE_RESET_MS) {
      // 静默 15min 无事件 —— 退避回到基准，但不清空计数
      this.waitMs = BASE_WAIT_MS
      this.sameCauseLimitOverride = null
    }
    this.lastActionAt = now

    // —— 短命退出前置 ——
    if (input.uptimeMs >= SHORT_LIVED_THRESHOLD_MS) {
      // 不是短命退出 —— 本次退出不累积计数
      return this.noopDecision(input.reasonCode)
    }

    // —— 计数口径过滤 ——
    // 不可重启原因直接过；两个守护合成的停止原因也不计数
    if (!input.restartable) return this.noopDecision(input.reasonCode)
    if (input.reasonCode === 'USER_STOPPED') return this.noopDecision(input.reasonCode)
    if (input.reasonCode === 'USER_REFUSED_CONTINUE') return this.noopDecision(input.reasonCode)

    // —— 两级计数 ——
    this.anyCauseCount++
    if (this.lastCause !== null && sameCause(this.lastCause, input.reasonCode)) {
      this.sameCauseCount++
    } else {
      this.sameCauseCount = 1
    }
    this.lastCause = input.reasonCode

    const sameLimit = this.sameCauseLimitOverride ?? SAME_CAUSE_LIMIT
    const triggerSame = this.sameCauseCount >= sameLimit
    const triggerAny = this.anyCauseCount >= ANY_CAUSE_LIMIT

    if (triggerSame || triggerAny) {
      const trigger: 'same-cause' | 'any-cause' = triggerSame ? 'same-cause' : 'any-cause'
      // 退避递增（不封顶逻辑在 nextWait 里）
      const thisWait = this.waitMs
      this.waitMs = this.nextWait()
      // 先留住**触发本次熔断的**计数，再清零。
      //
      // 原实现是先清零、再把已经归零的字段读进返回值，于是 decision 里这两个数
      // 恒为 0——而它们会随 `circuit-breaker` 事件广播给界面，用来告诉用户
      // 「连续失败了几次」。永远显示 0 等于没说。
      // 现有单测只断言 getSnapshot()（清零后的状态），没有断言 decision 的载荷，
      // 所以一直没被发现。
      const triggeredSameCause = this.sameCauseCount
      const triggeredAnyCause = this.anyCauseCount
      // 熔断发生后清空计数 —— 下次重拉从 0 开始
      this.sameCauseCount = 0
      this.anyCauseCount = 0
      this.lastCause = null
      return {
        shouldBlock: true,
        trigger,
        waitMs: thisWait,
        sameCauseCount: triggeredSameCause,
        anyCauseCount: triggeredAnyCause,
        reasonCode: input.reasonCode
      }
    }

    return this.noopDecision(input.reasonCode)
  }

  /** 用户对弹窗的应答 —— 继续 or 停止。 */
  onUserReply(kind: ReplyKind): { shouldRestart: boolean; waitMs: number } {
    this.lastActionAt = Date.now()
    if (kind === 'continue') {
      // D7：阈值降为 1，不重置已翻倍的退避
      this.sameCauseLimitOverride = 1
      return { shouldRestart: true, waitMs: this.waitMs }
    } else {
      // stop —— 由调用方写出 USER_REFUSED_CONTINUE 并决定不再重启；
      // 这里只重置状态，下次真正 start 时会从干净状态开始
      this.resetAll()
      return { shouldRestart: false, waitMs: 0 }
    }
  }

  /** 一次健康运行后主动 reset（外部也可以调）。 */
  resetAll(): void {
    this.sameCauseCount = 0
    this.anyCauseCount = 0
    this.lastCause = null
    this.waitMs = BASE_WAIT_MS
    this.sameCauseLimitOverride = null
  }

  /** 对外只读快照 —— 用于界面呈现熔断状态。 */
  getSnapshot() {
    return {
      singletonKey: this.singletonKey,
      sameCauseCount: this.sameCauseCount,
      anyCauseCount: this.anyCauseCount,
      waitMs: this.waitMs,
      sameCauseLimit: this.sameCauseLimitOverride ?? SAME_CAUSE_LIMIT
    }
  }

  // —— 内部 ——

  private nextWait(): number {
    const doubled = this.waitMs * 2
    return Math.min(doubled, MAX_WAIT_MS)
  }

  private noopDecision(reasonCode: string): RestartPolicyDecision {
    return {
      shouldBlock: false,
      trigger: null,
      waitMs: 0,
      sameCauseCount: this.sameCauseCount,
      anyCauseCount: this.anyCauseCount,
      reasonCode
    }
  }
}
