import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 用可控的 deferred 替身接管 sleep，精确掌控轮询循环的推进节奏，
// 避免 while(true) 无限循环拖垮测试。
const sleepMock = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({ sleep: sleepMock }))

import attachListenerForKillSelfOnParentExited from './attachListenerForKillSelfOnParentExited'

let sleepResolvers: Array<() => void>
let killSpy: ReturnType<typeof vi.spyOn>
let exitSpy: ReturnType<typeof vi.spyOn>

// 冲刷微任务队列，让 await sleep 后的续体得以执行
async function flushMicrotasks() {
  await Promise.resolve()
  await Promise.resolve()
}

beforeEach(() => {
  sleepResolvers = []
  sleepMock.mockReset().mockImplementation(() => new Promise<void>((r) => sleepResolvers.push(r)))
  killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true)
  exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
})

afterEach(() => {
  killSpy.mockRestore()
  exitSpy.mockRestore()
})

describe('attachListenerForKillSelfOnParentExited', () => {
  it('父进程存活时以信号 0 探活，且不退出', () => {
    attachListenerForKillSelfOnParentExited()
    // 首次探活在首个 await 之前同步执行
    expect(killSpy).toHaveBeenCalledTimes(1)
    expect(killSpy).toHaveBeenCalledWith(process.ppid, 0)
    expect(exitSpy).not.toHaveBeenCalled()
    expect(sleepMock).toHaveBeenCalledWith(1000)
  })

  it('每隔一次 sleep 周期再次探活', async () => {
    attachListenerForKillSelfOnParentExited()
    expect(killSpy).toHaveBeenCalledTimes(1)
    expect(sleepMock).toHaveBeenCalledTimes(1)

    // 解析第一次 sleep → 进入下一轮循环
    sleepResolvers[0]()
    await flushMicrotasks()

    expect(killSpy).toHaveBeenCalledTimes(2)
    expect(sleepMock).toHaveBeenCalledTimes(2)
    expect(sleepMock).toHaveBeenLastCalledWith(1000)
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it('父进程消失（kill 抛错）时以退出码 0 结束自身', () => {
    killSpy.mockImplementation(() => {
      throw new Error('ESRCH')
    })
    attachListenerForKillSelfOnParentExited()
    // kill 在首轮同步抛错，catch 中同步调用 process.exit(0)
    expect(exitSpy).toHaveBeenCalledWith(0)
    expect(killSpy).toHaveBeenCalledTimes(1)
  })
})
