import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { startWorkerHeartbeat, getWorkerIdFromEnv } from './worker-heartbeat'

vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({ sendToDaemon: vi.fn() }))

let savedWorkerId: string | undefined

beforeEach(() => {
  savedWorkerId = process.env.GEEKGEEKRUND_WORKER_ID
  vi.useFakeTimers()
})
afterEach(() => {
  if (savedWorkerId === undefined) delete process.env.GEEKGEEKRUND_WORKER_ID
  else process.env.GEEKGEEKRUND_WORKER_ID = savedWorkerId
  vi.useRealTimers()
})

describe('getWorkerIdFromEnv', () => {
  it('取到守护进程注入的 workerId', () => {
    process.env.GEEKGEEKRUND_WORKER_ID = 'geekAutoStartWithBossMain'
    expect(getWorkerIdFromEnv()).toBe('geekAutoStartWithBossMain')
  })

  it.each(['', undefined])('没有或为空时视为「本进程不是任务」（%s）', (v) => {
    if (v === undefined) delete process.env.GEEKGEEKRUND_WORKER_ID
    else process.env.GEEKGEEKRUND_WORKER_ID = v
    expect(getWorkerIdFromEnv()).toBeUndefined()
  })
})

describe('startWorkerHeartbeat', () => {
  it('**非任务进程什么也不做**——界面、助手进程都会走到这行', () => {
    delete process.env.GEEKGEEKRUND_WORKER_ID
    const send = vi.fn()
    expect(startWorkerHeartbeat({ send })).toBeNull()
    vi.advanceTimersByTime(60_000)
    expect(send).not.toHaveBeenCalled()
  })

  it('任务进程立即发一次，之后按间隔续发', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const stop = startWorkerHeartbeat({ send, workerId: 'w', intervalMs: 1_000 })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      { type: 'worker-heartbeat', workerId: 'w' },
      expect.objectContaining({ needCallback: false })
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(send).toHaveBeenCalledTimes(4)
    stop?.()
  })

  it('**发送失败不能把任务带崩**，也不中断后续心跳', async () => {
    const send = vi.fn().mockRejectedValue(new Error('守护进程不可达'))
    const stop = startWorkerHeartbeat({ send, workerId: 'w', intervalMs: 1_000 })
    await vi.advanceTimersByTimeAsync(2_000)
    expect(send).toHaveBeenCalledTimes(3)
    stop?.()
  })

  it('stop() 之后不再发', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const stop = startWorkerHeartbeat({ send, workerId: 'w', intervalMs: 1_000 })
    stop?.()
    const callsAtStop = send.mock.calls.length
    await vi.advanceTimersByTimeAsync(5_000)
    expect(send).toHaveBeenCalledTimes(callsAtStop)
  })
})
