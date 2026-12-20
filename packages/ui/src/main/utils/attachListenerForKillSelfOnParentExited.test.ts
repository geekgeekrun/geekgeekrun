import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// 用可控的 deferred 替身接管 sleep，精确掌控轮询循环的推进节奏，
// 避免 while(true) 无限循环拖垮测试。
const sleepMock = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({ sleep: sleepMock }))

// 守护进程连接：只需要它的事件总线
const daemonEEMock = vi.hoisted(() => {
  const { EventEmitter } = require('node:events')
  return new EventEmitter()
})
vi.mock('../flow/OPEN_SETTING_WINDOW/connect-to-daemon', () => ({ daemonEE: daemonEEMock }))

import attachListenerForKillSelfOnParentExited from './attachListenerForKillSelfOnParentExited'

let sleepResolvers: Array<() => void>
let killSpy: ReturnType<typeof vi.spyOn>
let exitSpy: ReturnType<typeof vi.spyOn>

// 冲刷微任务队列，让 await 后的续体得以执行
async function flushMicrotasks() {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve()
  }
}

beforeEach(() => {
  daemonEEMock.removeAllListeners()
  sleepResolvers = []
  sleepMock.mockReset().mockImplementation(() => new Promise<void>((r) => sleepResolvers.push(r)))
  killSpy = vi.spyOn(process, 'kill').mockImplementation(() => true)
  exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
})

afterEach(() => {
  killSpy.mockRestore()
  exitSpy.mockRestore()
})

describe('主判据：与守护进程的连接断开', () => {
  it('连接关闭即自行退出', async () => {
    attachListenerForKillSelfOnParentExited()
    expect(exitSpy).not.toHaveBeenCalled()

    daemonEEMock.emit('close')
    await flushMicrotasks()

    expect(exitSpy).toHaveBeenCalledWith(0)
  })

  it('退出前先收尾（关掉本任务派生的浏览器）', async () => {
    const onBeforeExit = vi.fn()
    attachListenerForKillSelfOnParentExited({ onBeforeExit })

    daemonEEMock.emit('close')
    await flushMicrotasks()

    expect(onBeforeExit).toHaveBeenCalledTimes(1)
    expect(exitSpy).toHaveBeenCalledWith(0)
  })

  it('收尾抛错不阻断退出——留一个连不上守护进程的孤儿更糟', async () => {
    const onBeforeExit = vi.fn().mockRejectedValue(new Error('关浏览器失败'))
    attachListenerForKillSelfOnParentExited({ onBeforeExit })

    daemonEEMock.emit('close')
    await flushMicrotasks()

    expect(exitSpy).toHaveBeenCalledWith(0)
  })

  it('只退出一次：连接关闭后父进程探活再失败也不重复收尾', async () => {
    const onBeforeExit = vi.fn()
    attachListenerForKillSelfOnParentExited({ onBeforeExit })

    daemonEEMock.emit('close')
    daemonEEMock.emit('close')
    await flushMicrotasks()

    expect(onBeforeExit).toHaveBeenCalledTimes(1)
  })
})

describe('兜底：ppid 轮询（连接尚未建立的窗口期）', () => {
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

    sleepResolvers[0]()
    await flushMicrotasks()

    expect(killSpy).toHaveBeenCalledTimes(2)
    expect(sleepMock).toHaveBeenLastCalledWith(1000)
    expect(exitSpy).not.toHaveBeenCalled()
  })

  it('父进程消失（kill 抛错）时以退出码 0 结束自身', async () => {
    killSpy.mockImplementation(() => {
      throw new Error('ESRCH')
    })
    attachListenerForKillSelfOnParentExited()
    await flushMicrotasks()

    expect(exitSpy).toHaveBeenCalledWith(0)
    expect(killSpy).toHaveBeenCalledTimes(1)
  })

  it('连接已断开导致退出后，轮询循环随即停止', async () => {
    attachListenerForKillSelfOnParentExited()
    expect(killSpy).toHaveBeenCalledTimes(1)

    daemonEEMock.emit('close')
    await flushMicrotasks()

    sleepResolvers[0]()
    await flushMicrotasks()

    // 没有再探活一次
    expect(killSpy).toHaveBeenCalledTimes(1)
  })
})
