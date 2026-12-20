import { describe, it, expect, vi, beforeEach } from 'vitest'
import mittBus from './mitt'

describe('mitt 事件总线', () => {
  beforeEach(() => {
    mittBus.all.clear()
  })

  it('导出单例（default export 为同一对象）', () => {
    expect(mittBus).toBeTruthy()
    expect(typeof mittBus.on).toBe('function')
    expect(typeof mittBus.emit).toBe('function')
    expect(typeof mittBus.off).toBe('function')
    expect(mittBus.all).toBeInstanceOf(Map)
  })

  it('on/emit：注册的处理函数能收到 emit 的负载', () => {
    const handler = vi.fn()
    mittBus.on('foo', handler)
    mittBus.emit('foo', { a: 1 })
    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler).toHaveBeenCalledWith({ a: 1 })
  })

  it('off：注销后不再收到事件', () => {
    const handler = vi.fn()
    mittBus.on('bar', handler)
    mittBus.off('bar', handler)
    mittBus.emit('bar', 123)
    expect(handler).not.toHaveBeenCalled()
  })

  it('支持通配符 "*" 监听所有事件', () => {
    const wildcard = vi.fn()
    mittBus.on('*', wildcard)
    mittBus.emit('evtA', 1)
    mittBus.emit('evtB', 2)
    expect(wildcard).toHaveBeenCalledTimes(2)
    expect(wildcard).toHaveBeenNthCalledWith(1, 'evtA', 1)
    expect(wildcard).toHaveBeenNthCalledWith(2, 'evtB', 2)
  })

  it('同一事件多个处理函数按注册顺序触发', () => {
    const calls: number[] = []
    mittBus.on('multi', () => calls.push(1))
    mittBus.on('multi', () => calls.push(2))
    mittBus.emit('multi')
    expect(calls).toEqual([1, 2])
  })
})
