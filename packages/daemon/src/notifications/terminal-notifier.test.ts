import { describe, it, expect, vi } from 'vitest'
import {
  createTerminalNotifier,
  buildTerminalNoticeText,
  type TerminalExitInfo
} from './terminal-notifier.js'

const INFO: TerminalExitInfo = {
  workerId: 'geek-auto-start-chat',
  taskId: 'task-1',
  reasonCode: 'LOGIN_STATUS_INVALID',
  reasonMessage: '登录状态无效，请重新登录 BOSS 直聘',
  exitCode: 82,
  signal: null,
  restartCount: 3
}

describe('buildTerminalNoticeText', () => {
  it('包含原因、说明与重启次数', () => {
    const text = buildTerminalNoticeText(INFO)
    expect(text).toContain('LOGIN_STATUS_INVALID')
    expect(text).toContain('登录状态无效')
    expect(text).toContain('累计重启：3 次')
    expect(text).toContain('退出码 82')
  })

  it('被信号终止时报告信号而不是退出码', () => {
    const text = buildTerminalNoticeText({ ...INFO, exitCode: null, signal: 'SIGTERM' })
    expect(text).toContain('信号 SIGTERM')
  })
})

describe('createTerminalNotifier', () => {
  it('未配置 token 时静默跳过', async () => {
    const send = vi.fn()
    const notify = createTerminalNotifier({
      readConfig: () => ({ data: {} }),
      send,
      log: () => {}
    })
    await notify(INFO)
    expect(send).not.toHaveBeenCalled()
  })

  it('读取配置失败时静默跳过并记日志', async () => {
    const send = vi.fn()
    const log = vi.fn()
    const notify = createTerminalNotifier({
      readConfig: () => {
        throw new Error('boom')
      },
      send,
      log
    })
    await notify(INFO)
    expect(send).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalled()
  })

  it('有 token 时发送，正文含原因', async () => {
    const send = vi.fn().mockResolvedValue({ ok: true, status: 200 })
    const notify = createTerminalNotifier({
      readConfig: () => ({ data: { groupRobotAccessToken: 'token-abc' } }),
      send,
      log: () => {}
    })
    await notify(INFO)
    expect(send).toHaveBeenCalledTimes(1)
    const [token, body] = send.mock.calls[0]
    expect(token).toBe('token-abc')
    expect(body).toContain('LOGIN_STATUS_INVALID')
  })

  it('非 2xx 只记日志，不抛错', async () => {
    const log = vi.fn()
    const notify = createTerminalNotifier({
      readConfig: () => ({ data: { groupRobotAccessToken: 'token-abc' } }),
      send: vi.fn().mockResolvedValue({ ok: false, status: 500 }),
      log
    })
    await expect(notify(INFO)).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('500'))
  })

  it('发送失败不抛错', async () => {
    const log = vi.fn()
    const notify = createTerminalNotifier({
      readConfig: () => ({ data: { groupRobotAccessToken: 'token-abc' } }),
      send: vi.fn().mockRejectedValue(new Error('network down')),
      log
    })
    await expect(notify(INFO)).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('network down'))
  })

  it('发送超时时不抛错', async () => {
    const log = vi.fn()
    const notify = createTerminalNotifier({
      readConfig: () => ({ data: { groupRobotAccessToken: 'token-abc' } }),
      send: () => new Promise(() => {}),
      log,
      timeoutMs: 10
    })
    await expect(notify(INFO)).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('超时'))
  })
})
