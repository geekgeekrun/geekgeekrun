import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { IdleSupervisor, isIdle, GRACE_STARTUP_MS, GRACE_IDLE_MS } from './idle-supervisor.js'

describe('空转判定', () => {
  // 三项全空才算空转：8 种组合矩阵
  const matrix: Array<[number, number, number, boolean]> = [
    [0, 0, 0, true],
    [1, 0, 0, false],
    [0, 1, 0, false],
    [0, 0, 1, false],
    [1, 1, 0, false],
    [1, 0, 1, false],
    [0, 1, 1, false],
    [1, 1, 1, false]
  ]
  it.each(matrix)(
    'sessions=%i tasks=%i schedules=%i -> 空转=%s',
    (sessions, tasks, schedules, expected) => {
      expect(isIdle({ sessions, tasks, schedules })).toBe(expected)
    }
  )

  it('配置了定时任务就永不判空转——它必须活着才能在预定时刻拉起任务', () => {
    expect(isIdle({ sessions: 0, tasks: 0, schedules: 1 })).toBe(false)
    expect(isIdle({ sessions: 0, tasks: 0, schedules: 99 })).toBe(false)
  })
})

describe('IdleSupervisor', () => {
  let counts: { sessions: number; tasks: number; schedules: number }
  let exitReason: string | null

  const makeSupervisor = (overrides = {}) =>
    new IdleSupervisor({
      getCounts: () => counts,
      onExit: (reason) => {
        exitReason = reason
      },
      ...overrides
    })

  beforeEach(() => {
    vi.useFakeTimers()
    counts = { sessions: 0, tasks: 0, schedules: 0 }
    exitReason = null
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** 推进假时钟并让 supervisor 按其 tick 间隔醒来 */
  const advance = (ms: number) => vi.advanceTimersByTime(ms)

  it('启动宽限期内全空也不退出——否则每次被拉起都会毫秒级自杀', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS - 100)
    expect(exitReason).toBeNull()
    expect(supervisor.isCountingDown).toBe(false)
  })

  it('过了启动宽限期才开始倒计时', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + 1_000)
    expect(exitReason).toBeNull()
    expect(supervisor.isCountingDown).toBe(true)
  })

  it('空闲宽限期走完才退出', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS - 1_000)
    expect(exitReason).toBeNull()
    advance(2_000)
    expect(exitReason).toBe('IDLE')
  })

  // 关键：不是「等这轮计时结束再重新判断」——那会让刚连上来的会话被连坐杀掉
  it('倒计时途中有新会话接入即撤销，之后一直不退', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + 20_000)
    expect(supervisor.isCountingDown).toBe(true)

    counts.sessions = 1
    advance(1_000)
    expect(supervisor.isCountingDown).toBe(false)

    advance(GRACE_IDLE_MS * 2)
    expect(exitReason).toBeNull()
  })

  it('会话再次断开后重新从头计时，而不是接着上次的进度', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + 25_000) // 已倒计时 25s
    counts.sessions = 1
    advance(1_000) // 撤销
    counts.sessions = 0

    advance(GRACE_IDLE_MS - 2_000) // 若接着上次进度，此刻早该退了
    expect(exitReason).toBeNull()
    advance(3_000)
    expect(exitReason).toBe('IDLE')
  })

  it('有任务在跑就不退', () => {
    counts.tasks = 1
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS * 2)
    expect(exitReason).toBeNull()
  })

  it('配置了定时任务就不退', () => {
    counts.schedules = 2
    const supervisor = makeSupervisor()
    supervisor.start()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS * 2)
    expect(exitReason).toBeNull()
  })

  it('--keep-alive 下完全不判定', () => {
    const supervisor = makeSupervisor({ keepAlive: true })
    supervisor.start()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS * 5)
    expect(exitReason).toBeNull()
    expect(supervisor.isCountingDown).toBe(false)
  })

  it('只退出一次', () => {
    const onExit = vi.fn()
    const supervisor = new IdleSupervisor({ getCounts: () => counts, onExit })
    supervisor.start()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS + 5_000)
    advance(GRACE_IDLE_MS * 2)
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('stop() 之后不再判定', () => {
    const supervisor = makeSupervisor()
    supervisor.start()
    supervisor.stop()
    advance(GRACE_STARTUP_MS + GRACE_IDLE_MS * 2)
    expect(exitReason).toBeNull()
  })
})
