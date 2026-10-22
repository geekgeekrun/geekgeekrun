import { describe, it, expect, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { installUnexpectedQuitGuard, UNEXPECTED_QUIT_EXIT_CODE } from './unexpected-quit-guard'

/**
 * 任务进程「不是自己决定退出」时不能以 0 退出。
 *
 * 守卫的有效性（Electron 对 SIGTERM/SIGINT/SIGHUP 的优雅关闭确实会经过 `before-quit`、
 * `app.exit(1)` 确实能把退出码改成 1，而显式 `process.exit(0)` 不会被它拦住）
 * 是在真实 Electron 上实测的，单测不依赖 Electron 二进制，只钉本模块自己的行为。
 */

function fakeApp() {
  const emitter = new EventEmitter()
  const exit = vi.fn()
  return {
    app: {
      on: (event: 'before-quit', listener: () => void) => emitter.on(event, listener),
      exit
    },
    emitter,
    exit
  }
}

describe('installUnexpectedQuitGuard', () => {
  it('退出码非 0', () => {
    expect(UNEXPECTED_QUIT_EXIT_CODE).not.toBe(0)
  })

  it('**任务进程：before-quit 时以非 0 退出，绝不是 0**', () => {
    const { app, emitter, exit } = fakeApp()
    expect(installUnexpectedQuitGuard(app, { GEEKGEEKRUND_WORKER_ID: 'geekAutoStartWithBossMain' })).toBe(true)

    emitter.emit('before-quit')

    expect(exit).toHaveBeenCalledTimes(1)
    expect(exit).toHaveBeenCalledWith(UNEXPECTED_QUIT_EXIT_CODE)
    expect(exit).not.toHaveBeenCalledWith(0)
  })

  it('**不认具体信号**：守卫只挂 before-quit 一个事件', () => {
    const { app, emitter } = fakeApp()
    installUnexpectedQuitGuard(app, { GEEKGEEKRUND_WORKER_ID: 'w' })
    expect(emitter.eventNames()).toEqual(['before-quit'])
  })

  it.each([
    ['没有 GEEKGEEKRUND_WORKER_ID（界面 / 独立助手进程）', {}],
    ['空字符串', { GEEKGEEKRUND_WORKER_ID: '' }],
    ['undefined', { GEEKGEEKRUND_WORKER_ID: undefined }]
  ])('非任务进程不装守卫：%s', (_name, env) => {
    const { app, emitter, exit } = fakeApp()
    expect(installUnexpectedQuitGuard(app, env)).toBe(false)
    expect(emitter.eventNames()).toEqual([])
    emitter.emit('before-quit')
    expect(exit).not.toHaveBeenCalled()
  })
})
