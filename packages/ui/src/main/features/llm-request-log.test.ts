import { describe, it, expect, vi, beforeEach } from 'vitest'

// —— sqlite-plugin：持久化替身，避免真实 DB / TypeORM ——
const saveGptCompletionRequestRecord = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/sqlite-plugin/dist/handlers', () => ({
  saveGptCompletionRequestRecord
}))

// initDb 与 runtime-file-utils 均为动态 import，需返回带 default 的模块形状
const initDb = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/sqlite-plugin', () => ({ initDb }))

const getPublicDbFilePath = vi.hoisted(() => vi.fn(() => '/tmp/db.sqlite'))
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs', () => ({
  getPublicDbFilePath
}))

import { RequestSceneEnum, recordGptCompletionRequest } from './llm-request-log'

describe('RequestSceneEnum —— 场景码', () => {
  it('枚举值稳定（作为落库常量不可随意变更）', () => {
    expect(RequestSceneEnum.testing).toBe(1)
    expect(RequestSceneEnum.readNoReplyAutoReminder).toBe(2)
    expect(RequestSceneEnum.geekAutoStartChatWithBoss).toBe(3)
  })
})

describe('recordGptCompletionRequest', () => {
  beforeEach(() => {
    saveGptCompletionRequestRecord.mockReset().mockResolvedValue(undefined)
    initDb.mockReset()
    getPublicDbFilePath.mockClear()
  })

  it('用 getPublicDbFilePath 的路径初始化 DB，并以 [payload] 落库', async () => {
    const ds = { name: 'datasource' }
    initDb.mockResolvedValue(ds)
    const payload = { scene: RequestSceneEnum.testing, prompt: 'hi' }

    await recordGptCompletionRequest(payload)

    expect(getPublicDbFilePath).toHaveBeenCalled()
    expect(initDb).toHaveBeenCalledWith('/tmp/db.sqlite')
    expect(saveGptCompletionRequestRecord).toHaveBeenCalledTimes(1)
    const [dsArg, records] = saveGptCompletionRequestRecord.mock.calls[0]
    expect(dsArg).toBe(ds)
    expect(records).toEqual([payload])
    // 落库的是浅拷贝，非原对象引用
    expect(records[0]).not.toBe(payload)
  })

  it('dbInitPromise 记忆化：多次调用只初始化一次 DB', async () => {
    initDb.mockResolvedValue({})
    // 前一个用例已触发过初始化；此处再调两次，initDb 不应再被调用
    const before = initDb.mock.calls.length
    await recordGptCompletionRequest({ a: 1 })
    await recordGptCompletionRequest({ a: 2 })
    expect(initDb.mock.calls.length).toBe(before)
    expect(saveGptCompletionRequestRecord).toHaveBeenCalledTimes(2)
  })
})
