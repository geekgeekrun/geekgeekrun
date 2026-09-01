import { describe, it, expect } from 'vitest'
import {
  OWNER_DETACHED,
  OWNER_KIND,
  createTaskId,
  sessionOwner,
  scheduleOwner,
  parseOwner,
  isDetached,
  OwnershipRegistry
} from './task-model.js'

describe('任务身份', () => {
  it('每次生成的 taskId 都不同', () => {
    const ids = new Set(Array.from({ length: 100 }, () => createTaskId()))
    expect(ids.size).toBe(100)
  })
})

describe('owner 构造与解析', () => {
  it('会话 owner 往返', () => {
    expect(parseOwner(sessionOwner('abc'))).toEqual({ kind: OWNER_KIND.SESSION, id: 'abc' })
  })

  it('定时任务 owner 往返', () => {
    expect(parseOwner(scheduleOwner('nightly'))).toEqual({
      kind: OWNER_KIND.SCHEDULE,
      id: 'nightly'
    })
  })

  it('id 中含冒号时只按第一个冒号切分', () => {
    expect(parseOwner('session:a:b:c')).toEqual({ kind: OWNER_KIND.SESSION, id: 'a:b:c' })
  })

  it('空 id 会被拒绝', () => {
    expect(() => sessionOwner('')).toThrow()
    expect(() => scheduleOwner(undefined)).toThrow()
  })

  // 宁可让任务多活着，也不要因为一个拼错的 owner 把它连坐杀掉
  it.each([
    ['detached', OWNER_DETACHED],
    ['空字符串', ''],
    ['undefined', undefined],
    ['无冒号', '乱七八糟'],
    ['未知 kind', 'nonsense:1'],
    ['冒号在首位', ':abc'],
    ['kind 有值但 id 为空', 'session:']
  ])('无法识别的 owner（%s）按 detached 处理', (_label, value) => {
    expect(parseOwner(value).kind).toBe(OWNER_KIND.DETACHED)
    expect(isDetached(value)).toBe(true)
  })
})

describe('OwnershipRegistry', () => {
  it('登记后可按 owner 取回其名下 task', () => {
    const registry = new OwnershipRegistry()
    const owner = sessionOwner('s1')
    registry.assign('t1', owner)
    registry.assign('t2', owner)
    expect(registry.tasksOwnedBy(owner).sort()).toEqual(['t1', 't2'])
    expect(registry.ownerOf('t1')).toBe(owner)
  })

  it('不同 owner 互不干扰', () => {
    const registry = new OwnershipRegistry()
    const a = sessionOwner('a')
    const b = sessionOwner('b')
    registry.assign('t1', a)
    registry.assign('t2', b)
    expect(registry.tasksOwnedBy(a)).toEqual(['t1'])
    expect(registry.tasksOwnedBy(b)).toEqual(['t2'])
  })

  it('detached 的 task 不进任何 owner 的名下', () => {
    const registry = new OwnershipRegistry()
    registry.assign('t1', OWNER_DETACHED)
    expect(registry.ownerOf('t1')).toBe(OWNER_DETACHED)
    expect(registry.tasksOwnedBy(OWNER_DETACHED)).toEqual([])
  })

  it('release 后不再属于任何 owner', () => {
    const registry = new OwnershipRegistry()
    const owner = sessionOwner('s1')
    registry.assign('t1', owner)
    registry.release('t1')
    expect(registry.tasksOwnedBy(owner)).toEqual([])
    expect(registry.ownerOf('t1')).toBeNull()
  })

  it('release 不存在的 taskId 不抛错', () => {
    const registry = new OwnershipRegistry()
    expect(() => registry.release('nope')).not.toThrow()
  })

  // 归属不变式：owner 消失 ⇒ 其名下 task 全部停止；detached 不受影响
  it('takeAllOwnedBy 取出全部并清空，detached 不受影响', () => {
    const registry = new OwnershipRegistry()
    const owner = sessionOwner('s1')
    registry.assign('t1', owner)
    registry.assign('t2', owner)
    registry.assign('t3', OWNER_DETACHED)

    expect(registry.takeAllOwnedBy(owner).sort()).toEqual(['t1', 't2'])
    expect(registry.tasksOwnedBy(owner)).toEqual([])
    expect(registry.ownerOf('t3')).toBe(OWNER_DETACHED)
  })

  it('takeAllOwnedBy 对 detached 恒为空——它不属于任何 owner', () => {
    const registry = new OwnershipRegistry()
    registry.assign('t1', OWNER_DETACHED)
    expect(registry.takeAllOwnedBy(OWNER_DETACHED)).toEqual([])
    expect(registry.ownerOf('t1')).toBe(OWNER_DETACHED)
  })

  it('owner 名下清空后不残留空集合', () => {
    const registry = new OwnershipRegistry()
    const owner = sessionOwner('s1')
    registry.assign('t1', owner)
    registry.release('t1')
    registry.assign('t2', owner)
    expect(registry.tasksOwnedBy(owner)).toEqual(['t2'])
  })

  it('同一 task 改归属后只属于新 owner', () => {
    const registry = new OwnershipRegistry()
    const a = sessionOwner('a')
    const b = sessionOwner('b')
    registry.assign('t1', a)
    registry.release('t1')
    registry.assign('t1', b)
    expect(registry.tasksOwnedBy(a)).toEqual([])
    expect(registry.tasksOwnedBy(b)).toEqual(['t1'])
  })
})
