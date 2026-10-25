import { describe, it, expect } from 'vitest'
import { KNOWN_WORKER_MODES, isKnownWorkerMode } from './worker-modes.mjs'

describe('已知 worker 白名单', () => {
  it('只包含用户任务，不包含内部辅助进程', () => {
    expect([...KNOWN_WORKER_MODES]).toEqual([
      'geekAutoStartWithBossMain',
      'readNoReplyAutoReminderMain'
    ])
    // 这些是内部 UI 辅助进程，不应被 Agent 启动
    expect(isKnownWorkerMode('launchBossSite')).toBe(false)
    expect(isKnownWorkerMode('launchDaemon')).toBe(false)
    expect(isKnownWorkerMode('downloadDependenciesForInit')).toBe(false)
  })

  it('非字符串一律拒绝', () => {
    expect(isKnownWorkerMode(undefined)).toBe(false)
    expect(isKnownWorkerMode(null)).toBe(false)
    expect(isKnownWorkerMode(123)).toBe(false)
    expect(isKnownWorkerMode({ mode: 'geekAutoStartWithBossMain' })).toBe(false)
  })
})
