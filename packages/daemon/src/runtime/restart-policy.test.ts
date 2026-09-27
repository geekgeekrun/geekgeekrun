/**
 * RestartPolicy 熔断状态机单测。
 *
 * 所有时间相关的断言用 vi.useFakeTimers()——fake timers 把 Date.now() 和
 * setTimeout 都接到了虚拟时钟上，让我们在毫秒级单位里验证退避递增、
 * 健康运行恢复、静默回基准这些行为，而不用真的等几十秒。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  RestartPolicy,
  SHORT_LIVED_THRESHOLD_MS,
  SAME_CAUSE_LIMIT,
  ANY_CAUSE_LIMIT,
  BASE_WAIT_MS,
  MAX_WAIT_MS,
  HEALTHY_RUN_MS,
  SILENCE_RESET_MS
} from './restart-policy.js'

function shortExit(policy: RestartPolicy, reasonCode: string, restartable = true) {
  policy.markStarted()
  return policy.onExit({ uptimeMs: SHORT_LIVED_THRESHOLD_MS - 1, reasonCode, restartable })
}

function longExit(policy: RestartPolicy, reasonCode: string, restartable = true) {
  policy.markStarted()
  return policy.onExit({ uptimeMs: SHORT_LIVED_THRESHOLD_MS + 1, reasonCode, restartable })
}

function HEALTHY_EXIT(policy: RestartPolicy, reasonCode: string) {
  policy.markStarted()
  return policy.onExit({ uptimeMs: HEALTHY_RUN_MS + 1, reasonCode, restartable: true })
}

describe('RestartPolicy — 两级计数触发', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('同因 3 次短命退出 → 熔断', () => {
    const p = new RestartPolicy('singleton-1')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    const d = shortExit(p, 'LOGIN_STATUS_INVALID')
    expect(d.shouldBlock).toBe(true)
    expect(d.trigger).toBe('same-cause')
    expect(d.waitMs).toBe(BASE_WAIT_MS)
  })

  it('同因 detail 不同不影响判定（只比 code）', () => {
    const p = new RestartPolicy('singleton-2')
    // onExit 接口只比 reasonCode，detail 根本不传进来 —— 自然隔离
    shortExit(p, 'ACCESS_IS_DENIED')
    shortExit(p, 'ACCESS_IS_DENIED')
    const d = shortExit(p, 'ACCESS_IS_DENIED')
    expect(d.shouldBlock).toBe(true)
  })

  it('原因轮换时同因计数反复归零 → 异因兜底 6 次熔断', () => {
    const p = new RestartPolicy('singleton-3')
    shortExit(p, 'ERR_INTERNET_DISCONNECTED')
    shortExit(p, 'ACCESS_IS_DENIED') // 换 code → sameCauseCount 归零
    shortExit(p, 'ERR_INTERNET_DISCONNECTED')
    shortExit(p, 'ACCESS_IS_DENIED')
    shortExit(p, 'ERR_INTERNET_DISCONNECTED')
    const d = shortExit(p, 'ACCESS_IS_DENIED') // 第 6 次短命异因
    expect(d.shouldBlock).toBe(true)
    expect(d.trigger).toBe('any-cause')
    // same-cause 永远到不了 3，any-cause 到 6 触发
  })

  it('跑满短命阈值才失败 → 不累积（偶发故障）', () => {
    const p = new RestartPolicy('singleton-4')
    // 11s 才失败 —— 不算短命
    longExit(p, 'LOGIN_STATUS_INVALID')
    longExit(p, 'LOGIN_STATUS_INVALID')
    const d = longExit(p, 'LOGIN_STATUS_INVALID')
    expect(d.shouldBlock).toBe(false)
  })

  it('不可重启原因不进入计数（本就一次即停）', () => {
    const p = new RestartPolicy('singleton-5')
    // LLM_UNAVAILABLE 是不可重启的
    const d = shortExit(p, 'LLM_UNAVAILABLE', false)
    expect(d.shouldBlock).toBe(false)
    expect(p.getSnapshot().sameCauseCount).toBe(0)
    expect(p.getSnapshot().anyCauseCount).toBe(0)
  })

  it('USER_STOPPED 与 USER_REFUSED_CONTINUE 不计数', () => {
    const p = new RestartPolicy('singleton-6')
    shortExit(p, 'USER_STOPPED', false)
    shortExit(p, 'USER_REFUSED_CONTINUE', false)
    expect(p.getSnapshot().sameCauseCount).toBe(0)
    expect(p.getSnapshot().anyCauseCount).toBe(0)
  })
})

describe('RestartPolicy — 退避递增 & 封顶', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('同因连续熔断 → 60s → 120s → 240s', () => {
    const p = new RestartPolicy('singleton-wait')
    let lastWait = 0
    for (let i = 0; i < 3; i++) {
      shortExit(p, 'LOGIN_STATUS_INVALID')
      shortExit(p, 'LOGIN_STATUS_INVALID')
      const d = shortExit(p, 'LOGIN_STATUS_INVALID')
      expect(d.shouldBlock).toBe(true)
      expect(d.waitMs).toBeGreaterThan(lastWait)
      lastWait = d.waitMs
    }
    expect(lastWait).toBe(240_000)
  })

  it('退避封顶 30min', () => {
    const p = new RestartPolicy('singleton-cap')
    let wait = 0
    for (let i = 0; i < 10; i++) {
      // 同因 3 次 → 熔断
      shortExit(p, 'COOKIE_INVALID')
      shortExit(p, 'COOKIE_INVALID')
      const d = shortExit(p, 'COOKIE_INVALID')
      expect(d.shouldBlock).toBe(true)
      wait = d.waitMs
    }
    expect(wait).toBeLessThanOrEqual(MAX_WAIT_MS)
    expect(wait).toBe(MAX_WAIT_MS)
  })
})

describe('RestartPolicy — 恢复路径', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('一次健康运行（>5min）→ 清空计数与退避', () => {
    const p = new RestartPolicy('singleton-healthy')
    // 先攒两次同因失败
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    expect(p.getSnapshot().sameCauseCount).toBe(2)
    // 健康跑满 5min 才退出（哪怕原因还是 LOGIN_STATUS_INVALID）
    HEALTHY_EXIT(p, 'LOGIN_STATUS_INVALID')
    expect(p.getSnapshot().sameCauseCount).toBe(0)
    expect(p.getSnapshot().anyCauseCount).toBe(0)
    expect(p.getSnapshot().waitMs).toBe(BASE_WAIT_MS)
  })

  it('静默 15min → 退避回到基准，但计数不清空', () => {
    const p = new RestartPolicy('singleton-silence')
    // 熔断一次让退避涨到 120s
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    // 等 15min
    vi.advanceTimersByTime(SILENCE_RESET_MS + 1)
    // 这次 exit 应触发静默恢复路径
    shortExit(p, 'LOGIN_STATUS_INVALID')
    // 退避回到基准
    expect(p.getSnapshot().waitMs).toBe(BASE_WAIT_MS)
  })

  it('守护进程重启（new RestartPolicy 实例）→ 状态自然归零', () => {
    // 状态只在内存，每个 RestartPolicy 实例一份
    const p1 = new RestartPolicy('singleton-restart')
    shortExit(p1, 'LOGIN_STATUS_INVALID')
    shortExit(p1, 'LOGIN_STATUS_INVALID')
    expect(p1.getSnapshot().sameCauseCount).toBe(2)

    // 重启 = new 实例
    const p2 = new RestartPolicy('singleton-restart')
    expect(p2.getSnapshot().sameCauseCount).toBe(0)
    expect(p2.getSnapshot().waitMs).toBe(BASE_WAIT_MS)
  })
})

describe('RestartPolicy — 用户应答', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('答 continue → 同因阈值降为 1，退避不重置', () => {
    const p = new RestartPolicy('singleton-continue')
    // 攒到熔断
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    // 用户答继续
    const reply = p.onUserReply('continue')
    expect(reply.shouldRestart).toBe(true)
    // 退避应该没重置
    expect(p.getSnapshot().waitMs).toBeGreaterThan(BASE_WAIT_MS)
    // 阈值应该降到 1
    expect(p.getSnapshot().sameCauseLimit).toBe(1)
  })

  it('continue 后再同因短命退出 → 立即再次熔断（阈值=1）', () => {
    const p = new RestartPolicy('singleton-continue-again')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID') // 第一次熔断
    p.onUserReply('continue')
    // 只一次同因就熔断了
    const d = shortExit(p, 'LOGIN_STATUS_INVALID')
    expect(d.shouldBlock).toBe(true)
    expect(d.trigger).toBe('same-cause')
  })

  it('答 stop → 应该不再重启 + 状态清空', () => {
    const p = new RestartPolicy('singleton-stop')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    shortExit(p, 'LOGIN_STATUS_INVALID')
    const reply = p.onUserReply('stop')
    expect(reply.shouldRestart).toBe(false)
    expect(p.getSnapshot().sameCauseCount).toBe(0)
  })
})

describe('RestartPolicy — 边界 & 稳定性', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('空 singletonKey 也能工作（只是没法去重）', () => {
    const p = new RestartPolicy('')
    expect(() => shortExit(p, 'LOGIN_STATUS_INVALID')).not.toThrow()
  })

  it('连续熔断 10 次不抛错、状态机不卡壳', () => {
    const p = new RestartPolicy('singleton-stress')
    for (let i = 0; i < 10; i++) {
      // 同因 3 次 → 熔断 → 答 continue → 同因 1 次再熔断
      shortExit(p, 'LOGIN_STATUS_INVALID')
      shortExit(p, 'LOGIN_STATUS_INVALID')
      shortExit(p, 'LOGIN_STATUS_INVALID')
      p.onUserReply('continue')
      shortExit(p, 'LOGIN_STATUS_INVALID') // 阈值已降到 1，立即熔断
      p.onUserReply('continue')
    }
    // 最终退避封顶
    expect(p.getSnapshot().waitMs).toBe(MAX_WAIT_MS)
  })

  it('markStarted + onExit 的计数口径：从进程启动计 uptime', () => {
    const p = new RestartPolicy('singleton-timing')
    // 只调 onExit 不 markStarted——uptime 照样生效
    const d = p.onExit({ uptimeMs: 5000, reasonCode: 'LOGIN_STATUS_INVALID', restartable: true })
    expect(d.shouldBlock).toBe(false)
  })
})

// ─── 熔断决策的载荷 ────────────────────────────────────────────────────

describe('熔断决策携带触发时的计数（而不是清零后的 0）', () => {
  /**
   * `decision.sameCauseCount` / `anyCauseCount` 会随 `circuit-breaker` 事件广播给
   * 界面，用来告诉用户「连续失败了几次」。原实现先清零再读，于是恒为 0——
   * 而既有用例只断言 getSnapshot()（清零后的状态），恰好绕开了这个字段。
   */
  it('same-cause 触发时报出触发阈值，而不是 0', () => {
    const p = new RestartPolicy()
    let decision = p.onExit({ uptimeMs: 100, reasonCode: 'COOKIE_INVALID', restartable: true })
    expect(decision.shouldBlock).toBe(false)
    decision = p.onExit({ uptimeMs: 100, reasonCode: 'COOKIE_INVALID', restartable: true })
    expect(decision.shouldBlock).toBe(false)
    decision = p.onExit({ uptimeMs: 100, reasonCode: 'COOKIE_INVALID', restartable: true })

    expect(decision.shouldBlock).toBe(true)
    expect(decision.trigger).toBe('same-cause')
    expect(decision.sameCauseCount, '应当是触发熔断的那个次数').toBe(SAME_CAUSE_LIMIT)
    expect(decision.anyCauseCount).toBe(SAME_CAUSE_LIMIT)
  })

  it('清零仍然发生——下一轮从 0 重新累积', () => {
    const p = new RestartPolicy()
    for (let i = 0; i < SAME_CAUSE_LIMIT; i += 1) {
      p.onExit({ uptimeMs: 100, reasonCode: 'COOKIE_INVALID', restartable: true })
    }
    expect(p.getSnapshot().sameCauseCount).toBe(0)
    expect(p.getSnapshot().anyCauseCount).toBe(0)
  })
})
