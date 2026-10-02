import { describe, it, expect } from 'vitest'
import {
  HEARTBEAT_INTERVAL_MS,
  UNRESPONSIVE_THRESHOLD_MS,
  LIVENESS_SCAN_INTERVAL_MS,
  SUSPEND_DRIFT_FACTOR
} from './task-liveness.mjs'

describe('任务存活判定的时间常量', () => {
  it('**阈值必须显著大于心跳间隔**——否则偶发一次丢失就会误杀', () => {
    expect(UNRESPONSIVE_THRESHOLD_MS).toBeGreaterThanOrEqual(HEARTBEAT_INTERVAL_MS * 3)
  })

  it('扫描间隔要小于阈值，否则判定本身就会迟到一整轮', () => {
    expect(LIVENESS_SCAN_INTERVAL_MS).toBeLessThan(UNRESPONSIVE_THRESHOLD_MS)
  })

  it('漂移倍数大于 1，否则正常的定时器抖动会被误判成休眠', () => {
    expect(SUSPEND_DRIFT_FACTOR).toBeGreaterThan(1)
  })
})
