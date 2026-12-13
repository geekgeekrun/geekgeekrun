import { describe, expect, it, vi } from 'vitest'
import { waitForDaemonHandshake } from './daemon-handshake'

function createClock() {
  let current = 0
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    }
  }
}

describe('waitForDaemonHandshake', () => {
  it('一次连接 + ping 成功即返回', async () => {
    const connect = vi.fn().mockResolvedValue(undefined)
    const ping = vi.fn().mockResolvedValue(undefined)
    await waitForDaemonHandshake({ connect, ping }, { timeoutMs: 1000 })
    expect(connect).toHaveBeenCalledTimes(1)
    expect(ping).toHaveBeenCalledTimes(1)
  })

  it('连接失败后按退避重试，直到成功', async () => {
    const clock = createClock()
    const wait = vi.fn(async (ms: number) => clock.advance(ms))
    const connect = vi
      .fn()
      .mockRejectedValueOnce(new Error('lock missing'))
      .mockResolvedValue(undefined)
    const ping = vi.fn().mockResolvedValue(undefined)

    await waitForDaemonHandshake(
      { connect, ping },
      { timeoutMs: 5000, now: clock.now, wait }
    )

    expect(connect).toHaveBeenCalledTimes(2)
    expect(ping).toHaveBeenCalledTimes(1)
    expect(wait).toHaveBeenCalledWith(250)
  })

  it('超时后抛出带最后错误信息的异常', async () => {
    const clock = createClock()
    const wait = vi.fn(async (ms: number) => clock.advance(ms))
    const connect = vi.fn().mockRejectedValue(new Error('connection refused'))
    const ping = vi.fn()

    await expect(
      waitForDaemonHandshake({ connect, ping }, { timeoutMs: 1000, now: clock.now, wait })
    ).rejects.toThrow('守护进程握手超时：connection refused')

    expect(ping).not.toHaveBeenCalled()
    expect(connect.mock.calls.length).toBeGreaterThan(1)
    // 退避不超过上限
    for (const [ms] of wait.mock.calls) {
      expect(Number(ms)).toBeLessThanOrEqual(2000)
    }
  })
})
