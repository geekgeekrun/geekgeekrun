import { describe, it, expect, vi, beforeEach } from 'vitest'

// —— sqlite-plugin：持久化替身，避免真实 DB / TypeORM ——
const saveGptCompletionRequestRecord = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/sqlite-plugin/dist/handlers', () => ({
  saveGptCompletionRequestRecord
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
  })

  it('以 [payload] 落库，ds 参数为 null（sqlite-plugin 已切 daemon 端点）', async () => {
    const payload = { scene: RequestSceneEnum.testing, prompt: 'hi' }

    await recordGptCompletionRequest(payload)

    expect(saveGptCompletionRequestRecord).toHaveBeenCalledTimes(1)
    const [dsArg, records] = saveGptCompletionRequestRecord.mock.calls[0]
    expect(dsArg).toBeNull()
    expect(records).toEqual([payload])
    // 落库的是浅拷贝，非原对象引用
    expect(records[0]).not.toBe(payload)
  })

  it('多次调用不会触发额外开销（无 initDb 记忆化逻辑）', async () => {
    await recordGptCompletionRequest({ a: 1 })
    await recordGptCompletionRequest({ a: 2 })
    expect(saveGptCompletionRequestRecord).toHaveBeenCalledTimes(2)
    // 两次 ds 都是 null
    expect(saveGptCompletionRequestRecord.mock.calls[0][0]).toBeNull()
    expect(saveGptCompletionRequestRecord.mock.calls[1][0]).toBeNull()
  })
})
