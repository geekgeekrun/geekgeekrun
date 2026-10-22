import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { installSignalExit, SIGNAL_EXIT_CODES } from './exit-on-signal'

/**
 * worker 被信号终止时怎么退出。
 *
 * 产品口径：退出码为 0 才算正常，非 0（含没有退出码）一律异常。
 * 而 Electron 对 SIGTERM / SIGINT / SIGHUP 默认都以 0 退出（实测，且与是否有处理函数无关），
 * 所以处理函数里的退出码**不能是 0**。
 */

let handlers: Record<string, () => void>
let exitSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  handlers = {}
  vi.spyOn(process, 'on').mockImplementation(((ev: string, fn: () => void) => {
    handlers[ev] = fn
    return process
  }) as never)
  exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('installSignalExit', () => {
  it('退出码取 shell 约定：128 + 信号编号', () => {
    expect(SIGNAL_EXIT_CODES).toEqual({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })
  })

  it('三个信号都注册了处理函数', () => {
    installSignalExit()
    expect(Object.keys(handlers).sort()).toEqual(['SIGHUP', 'SIGINT', 'SIGTERM'])
  })

  it.each([
    ['SIGTERM', 143],
    ['SIGINT', 130],
    ['SIGHUP', 129]
  ])('**收到 %s 时以 %i 退出，绝不是 0**', (signal, expected) => {
    installSignalExit()
    handlers[signal]()
    expect(exitSpy).toHaveBeenCalledTimes(1)
    expect(exitSpy).toHaveBeenCalledWith(expected)
    expect(exitSpy).not.toHaveBeenCalledWith(0)
  })

  it('每个信号的退出码彼此不同，且都非 0', () => {
    // 标成 number[]：常量是字面量类型（129 | 130 | 143），直接和 0 比较会被 TS 判为「永不相等」
    const codes: number[] = Object.values(SIGNAL_EXIT_CODES)
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.every((c) => c !== 0)).toBe(true)
  })
})
