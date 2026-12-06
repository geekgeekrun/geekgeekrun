import { describe, it, expect, vi } from 'vitest'

const spawnSync = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ default: { spawnSync } }))

import { readProcessStartTime } from './process-identity.mjs'

/**
 * 同步查询必须带超时：PowerShell / WMI 在少数机器上可能卡住，而调用方是
 * Electron 主进程或守护进程的单例仲裁——不能把事件循环无限挂住。
 */
describe('readProcessStartTime 的超时保护', () => {
  it('查询带超时与 windowsHide；超时按「无法核验」返回 null', () => {
    spawnSync.mockReturnValue({
      status: null,
      error: { code: 'ETIMEDOUT' },
      stdout: ''
    })

    expect(readProcessStartTime(12345)).toBeNull()

    const options = spawnSync.mock.calls[0][2]
    expect(options.timeout).toBeGreaterThan(0)
    expect(options.windowsHide).toBe(true)
  })
})
