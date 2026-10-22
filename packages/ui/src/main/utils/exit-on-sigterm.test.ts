import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { installSigtermExit, SIGTERM_EXIT_CODE } from './exit-on-sigterm'

/**
 * worker 在 SIGTERM 里怎么退出。
 *
 * 起因：用户从系统任务管理器结束 worker 进程，被记成了「正常退出」且不重启。
 * 根子是退出码 0——Electron 收到 SIGTERM 时默认就以 0 退出，守护进程又把未上报的
 * 0 记作正常。所以处理函数里的退出码**不能是 0**。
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

describe('installSigtermExit', () => {
  it('退出码是 143（128 + SIGTERM）', () => {
    expect(SIGTERM_EXIT_CODE).toBe(143)
  })

  it('注册了 SIGTERM 处理函数', () => {
    installSigtermExit()
    expect(typeof handlers.SIGTERM).toBe('function')
  })

  it('**收到 SIGTERM 时以 143 退出，绝不是 0**', () => {
    installSigtermExit()
    handlers.SIGTERM()
    expect(exitSpy).toHaveBeenCalledTimes(1)
    expect(exitSpy).toHaveBeenCalledWith(143)
    expect(exitSpy).not.toHaveBeenCalledWith(0)
  })

  it('不顺手处理别的信号（SIGINT / SIGHUP 在 Electron 里的行为没核实过）', () => {
    installSigtermExit()
    expect(Object.keys(handlers)).toEqual(['SIGTERM'])
  })
})
