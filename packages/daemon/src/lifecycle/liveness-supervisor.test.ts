import { describe, it, expect, vi } from 'vitest'
import {
  scanLiveness,
  startLivenessSupervisor,
  SUSPEND_DRIFT_FACTOR,
  type LivenessTask
} from './liveness-supervisor.js'

const SCAN = 20_000
const THRESHOLD = 60_000

function input(partial: Partial<Parameters<typeof scanLiveness>[0]> = {}) {
  const now = 1_000_000
  return {
    now,
    lastScanAt: now - SCAN,
    scanIntervalMs: SCAN,
    tasks: [] as LivenessTask[],
    thresholdMs: THRESHOLD,
    ...partial
  }
}

describe('scanLiveness', () => {
  it('心跳正常的任务不被判失能', () => {
    const now = 1_000_000
    const r = scanLiveness(input({ tasks: [{ workerId: 'a', lastHeartbeatAt: now - 5_000 }] }))
    expect(r).toEqual({ unresponsive: [], suspended: false })
  })

  it('超过阈值没心跳 → 判失能', () => {
    const now = 1_000_000
    const r = scanLiveness(
      input({ tasks: [{ workerId: 'a', lastHeartbeatAt: now - THRESHOLD - 1 }] })
    )
    expect(r.unresponsive).toEqual(['a'])
    expect(r.suspended).toBe(false)
  })

  it('恰好等于阈值还不算（边界不杀）', () => {
    const now = 1_000_000
    const r = scanLiveness(input({ tasks: [{ workerId: 'a', lastHeartbeatAt: now - THRESHOLD }] }))
    expect(r.unresponsive).toEqual([])
  })

  it('只杀该杀的，不连坐', () => {
    const now = 1_000_000
    const r = scanLiveness(
      input({
        tasks: [
          { workerId: 'alive', lastHeartbeatAt: now - 1_000 },
          { workerId: 'dead', lastHeartbeatAt: now - THRESHOLD - 1 }
        ]
      })
    )
    expect(r.unresponsive).toEqual(['dead'])
  })

  // ── 这组是本模块存在的理由 ──
  describe('机器休眠 vs 任务死亡', () => {
    it('**定时器大幅迟到 → 判定为进程被挂起，本轮不杀任何人**', () => {
      const now = 1_000_000
      const r = scanLiveness(
        input({
          // 睡了两小时：守护进程自己的定时器也没走
          lastScanAt: now - 2 * 3600_000,
          tasks: [
            { workerId: 'a', lastHeartbeatAt: now - 2 * 3600_000 },
            { workerId: 'b', lastHeartbeatAt: now - 2 * 3600_000 }
          ]
        })
      )
      expect(r.suspended).toBe(true)
      // 关键：所有人的心跳都「过期」了，但一个都不能杀——它们可能个个都好好的
      expect(r.unresponsive).toEqual([])
    })

    it('刚好没到漂移阈值时仍按正常判定', () => {
      const now = 1_000_000
      const r = scanLiveness(
        input({
          lastScanAt: now - SCAN * SUSPEND_DRIFT_FACTOR,
          tasks: [{ workerId: 'a', lastHeartbeatAt: now - THRESHOLD - 1 }]
        })
      )
      expect(r.suspended).toBe(false)
      expect(r.unresponsive).toEqual(['a'])
    })

    it('唤醒后基线重置，真死的任务至多晚一个窗口被发现', () => {
      const t0 = 1_000_000
      const tasks: LivenessTask[] = [
        { workerId: 'alive', lastHeartbeatAt: t0 - 2 * 3600_000 },
        { workerId: 'dead', lastHeartbeatAt: t0 - 2 * 3600_000 }
      ]
      // 第一轮：检测到挂起，不杀
      expect(scanLiveness(input({ now: t0, lastScanAt: t0 - 2 * 3600_000, tasks })).suspended).toBe(
        true
      )
      // 调用方据此重置基线
      tasks.forEach((t) => (t.lastHeartbeatAt = t0))
      // 活着的那个继续上报，死的那个不动
      const t1 = t0 + THRESHOLD + 1
      tasks[0].lastHeartbeatAt = t1 - 1_000
      const r = scanLiveness(input({ now: t1, lastScanAt: t1 - SCAN, tasks }))
      expect(r.unresponsive).toEqual(['dead'])
    })
  })
})

describe('startLivenessSupervisor', () => {
  it('失能任务逐个交给 onUnresponsive', () => {
    let now = 1_000_000
    const onUnresponsive = vi.fn()
    const onResumeFromSuspend = vi.fn()
    const h = startLivenessSupervisor({
      listTasks: () => [{ workerId: 'dead', lastHeartbeatAt: now - THRESHOLD - 1 }],
      onUnresponsive,
      onResumeFromSuspend,
      scanIntervalMs: SCAN,
      thresholdMs: THRESHOLD,
      now: () => now
    })
    now += SCAN
    h.tick()
    expect(onUnresponsive).toHaveBeenCalledWith('dead')
    expect(onResumeFromSuspend).not.toHaveBeenCalled()
    h.stop()
  })

  it('检测到挂起时只重置基线，不回收任何任务', () => {
    let now = 1_000_000
    const onUnresponsive = vi.fn()
    const onResumeFromSuspend = vi.fn()
    const h = startLivenessSupervisor({
      listTasks: () => [{ workerId: 'a', lastHeartbeatAt: 0 }],
      onUnresponsive,
      onResumeFromSuspend,
      scanIntervalMs: SCAN,
      thresholdMs: THRESHOLD,
      now: () => now
    })
    now += 2 * 3600_000
    h.tick()
    expect(onResumeFromSuspend).toHaveBeenCalledOnce()
    expect(onUnresponsive).not.toHaveBeenCalled()
    h.stop()
  })

  it('stop() 之后定时器不再触发', () => {
    vi.useFakeTimers()
    const listTasks = vi.fn(() => [])
    const h = startLivenessSupervisor({
      listTasks,
      onUnresponsive: vi.fn(),
      onResumeFromSuspend: vi.fn(),
      scanIntervalMs: 50
    })
    h.stop()
    vi.advanceTimersByTime(500)
    expect(listTasks).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})
