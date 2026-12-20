/**
 * 任务存活判定。
 *
 * 规范 `daemon-lifecycle` 原有的「任务自身的失联自愈」管的是**任务失去守护进程
 * 连接时自行退出**。但那只覆盖「连不上了」这一种死法，覆盖不了另一种：
 * **进程还活着、连接也好好的，就是不干活了**。
 *
 * 实测的那次（2026-10-02）：电脑休眠后浏览器自动化停住，worker 从 02:16 到 04:50
 * 反复抛 `TimeoutError: Timed out after waiting 120000ms`——全是**未处理的 promise
 * 拒绝**，进程一直没退，于是长期占住任务名，后续所有启动都被判为「已在运行」。
 *
 * 所以补这一侧：任务周期上报心跳，守护进程超过阈值没收到就判定失能并回收。
 */

/**
 * 时间常量取自协议包——它们分属两个进程（心跳由任务发、阈值由守护进程判），
 * 两边各写一份迟早会漂成「间隔比阈值还长」。
 *
 * 其中 `SUSPEND_DRIFT_FACTOR` 是本模块最关键的一条：检测到挂起时本轮**不判定**，
 * 调用方重置全部基线，相当于重新给一个完整的宽限窗口；
 * 真死的任务至多晚一个窗口被发现。
 */
export {
  HEARTBEAT_INTERVAL_MS,
  UNRESPONSIVE_THRESHOLD_MS,
  LIVENESS_SCAN_INTERVAL_MS,
  SUSPEND_DRIFT_FACTOR
} from '@geekgeekrun/protocol/task-liveness.mjs'

import {
  UNRESPONSIVE_THRESHOLD_MS,
  LIVENESS_SCAN_INTERVAL_MS,
  SUSPEND_DRIFT_FACTOR
} from '@geekgeekrun/protocol/task-liveness.mjs'

export interface LivenessTask {
  workerId: string
  /** 最近一次心跳（或任务启动）的时刻 */
  lastHeartbeatAt: number
}

export interface LivenessScanInput {
  now: number
  /** 上一轮扫描的时刻 */
  lastScanAt: number
  /** 预期的扫描间隔 */
  scanIntervalMs: number
  tasks: LivenessTask[]
  thresholdMs: number
}

export interface LivenessScanResult {
  /** 判定失能、应当回收的 workerId */
  unresponsive: string[]
  /**
   * 本轮检测到进程曾被挂起（机器休眠等）。
   * 为 true 时 `unresponsive` 必为空，调用方应把所有任务的基线重置到 `now`。
   */
  suspended: boolean
}

/**
 * 扫一轮。纯函数——时间与任务表都从入参来，便于把「休眠」这种场景写成用例。
 */
export function scanLiveness(input: LivenessScanInput): LivenessScanResult {
  const { now, lastScanAt, scanIntervalMs, tasks, thresholdMs } = input

  const elapsed = now - lastScanAt
  if (elapsed > scanIntervalMs * SUSPEND_DRIFT_FACTOR) {
    return { unresponsive: [], suspended: true }
  }

  return {
    unresponsive: tasks
      .filter((t) => now - t.lastHeartbeatAt > thresholdMs)
      .map((t) => t.workerId),
    suspended: false
  }
}

export interface LivenessSupervisorOptions {
  listTasks: () => LivenessTask[]
  /** 判定失能后的处置（回收任务） */
  onUnresponsive: (workerId: string) => void
  /** 检测到挂起后重置全部基线 */
  onResumeFromSuspend: () => void
  scanIntervalMs?: number
  thresholdMs?: number
  now?: () => number
}

export interface LivenessSupervisorHandle {
  /** 手动驱动一轮——测试用，也供需要立即判定的场合 */
  tick: () => LivenessScanResult
  stop: () => void
}

export function startLivenessSupervisor(
  opts: LivenessSupervisorOptions
): LivenessSupervisorHandle {
  const now = opts.now ?? (() => Date.now())
  const scanIntervalMs = opts.scanIntervalMs ?? LIVENESS_SCAN_INTERVAL_MS
  const thresholdMs = opts.thresholdMs ?? UNRESPONSIVE_THRESHOLD_MS
  let lastScanAt = now()

  function tick(): LivenessScanResult {
    const current = now()
    const result = scanLiveness({
      now: current,
      lastScanAt,
      scanIntervalMs,
      tasks: opts.listTasks(),
      thresholdMs
    })
    lastScanAt = current
    if (result.suspended) {
      opts.onResumeFromSuspend()
    } else {
      for (const workerId of result.unresponsive) {
        opts.onUnresponsive(workerId)
      }
    }
    return result
  }

  const timer = setInterval(tick, scanIntervalMs)
  timer.unref?.()

  return {
    tick,
    stop: () => clearInterval(timer)
  }
}
