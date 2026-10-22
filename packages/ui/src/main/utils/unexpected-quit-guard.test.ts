import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import {
  installUnexpectedQuitGuard,
  UNEXPECTED_QUIT_REASON,
  type QuitGuardApp
} from './unexpected-quit-guard'

/**
 * 任务进程「不是自己决定退出」时：**先上报退出原因，再以非 0 退出**。
 *
 * 上报是规范的硬性要求（`daemon-service`「退出原因上报与合成」：任务在自行退出前 MUST 先上报，
 * 收到确认再退出，确认超时则直接退出）。守卫的首版直接 `app.exit(1)`，没有上报——这里钉住。
 *
 * 守卫的有效性（Electron 对 SIGTERM/SIGINT/SIGHUP 的优雅关闭经过 `before-quit`、
 * `preventDefault` 能把退出推迟到异步上报完成、`app.exit(1)` 能把退出码改成 1，
 * 而任务自己的 `process.exit(0)` 不经过它）是在真实 Electron 上实测的，
 * 单测不依赖 Electron 二进制，只钉本模块自己的行为。
 */

const TASK_ENV = { GEEKGEEKRUND_WORKER_ID: 'geekAutoStartWithBossMain' }

function setup() {
  const emitter = new EventEmitter()
  const calls: string[] = []
  const exit = vi.fn((code?: number) => {
    calls.push(`exit(${code})`)
  })
  const app: QuitGuardApp = {
    on: (event, listener) => emitter.on(event, listener),
    exit
  }
  /** 一个可手动放行的「上报」，用来钉住先后顺序 */
  let release!: (ok: boolean) => void
  const report = vi.fn((code: string) => {
    calls.push(`report(${code})`)
    return new Promise<boolean>((resolve) => {
      release = resolve
    })
  })
  const fireBeforeQuit = () => {
    const event = { preventDefault: vi.fn() }
    emitter.emit('before-quit', event)
    return event
  }
  return { app, emitter, exit, report, calls, fireBeforeQuit, release: (ok = true) => release(ok) }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('installUnexpectedQuitGuard', () => {
  it('**先上报、再退出**：上报还没返回时不能退出', async () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })

    t.fireBeforeQuit()
    await flush()

    expect(t.report).toHaveBeenCalledTimes(1)
    expect(t.exit, '上报还在途，不能退出').not.toHaveBeenCalled()

    t.release(true)
    await flush()

    expect(t.calls).toEqual([`report(${UNEXPECTED_QUIT_REASON})`, 'exit(1)'])
  })

  it('**推迟退出**：before-quit 里 preventDefault，否则异步上报来不及完成', () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })
    const event = t.fireBeforeQuit()
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })

  it('上报的原因是 TERMINATED_EXTERNALLY', async () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })
    t.fireBeforeQuit()
    expect(UNEXPECTED_QUIT_REASON).toBe('TERMINATED_EXTERNALLY')
    expect(t.report).toHaveBeenCalledWith('TERMINATED_EXTERNALLY')
  })

  it('**上报失败（守护进程不可达 / 超时）也照样退出**——不能因为说不出原因就不退', async () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })
    t.fireBeforeQuit()
    t.release(false)
    await flush()
    expect(t.exit).toHaveBeenCalledWith(1)
  })

  it('**上报抛异常也照样退出**', async () => {
    const t = setup()
    const throwing = vi.fn(async () => {
      throw new Error('boom')
    })
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: throwing })
    t.fireBeforeQuit()
    await flush()
    expect(t.exit).toHaveBeenCalledWith(1)
  })

  it('退出码非 0，且绝不是 0', async () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })
    t.fireBeforeQuit()
    t.release(true)
    await flush()
    expect(t.exit).not.toHaveBeenCalledWith(0)
  })

  it('**重复触发 before-quit（又来一个信号）只上报一次，且仍推迟退出**', async () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })

    const first = t.fireBeforeQuit()
    const second = t.fireBeforeQuit()
    await flush()

    expect(t.report).toHaveBeenCalledTimes(1)
    // 第二次也必须 preventDefault：放行它，Electron 就会在我们 app.exit(1) 之前以 0 退出
    expect(first.preventDefault).toHaveBeenCalledOnce()
    expect(second.preventDefault).toHaveBeenCalledOnce()
    expect(t.exit).not.toHaveBeenCalled()

    t.release(true)
    await flush()
    expect(t.exit).toHaveBeenCalledTimes(1)
  })

  it('不认具体信号：守卫只挂 before-quit 一个事件', () => {
    const t = setup()
    installUnexpectedQuitGuard(t.app, { env: TASK_ENV, report: t.report })
    expect(t.emitter.eventNames()).toEqual(['before-quit'])
  })

  it.each([
    ['没有 GEEKGEEKRUND_WORKER_ID（界面 / 独立助手进程）', {}],
    ['空字符串', { GEEKGEEKRUND_WORKER_ID: '' }],
    ['undefined', { GEEKGEEKRUND_WORKER_ID: undefined }]
  ])('非任务进程不装守卫：%s', (_name, env) => {
    const t = setup()
    expect(installUnexpectedQuitGuard(t.app, { env, report: t.report })).toBe(false)
    expect(t.emitter.eventNames()).toEqual([])
    t.fireBeforeQuit()
    expect(t.report).not.toHaveBeenCalled()
    expect(t.exit).not.toHaveBeenCalled()
  })
})
