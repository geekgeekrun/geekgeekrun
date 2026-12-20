import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MarkAsNotSuitOp, MarkAsNotSuitReason } from './enums.js'

/**
 * 跨轮次记忆回灌（规范 data-persistence「持久层作为跨轮次记忆回灌屏蔽集合」）。
 *
 * P9 端点化时这段被改成了 stub——只打一句 warn 就返回，注释写着「正确做法是让
 * daemon 暴露 GET 端点」。那些端点后来确实落地了，但这段没跟着恢复，于是
 * **跨轮次去重整个失效**：每轮都从空集合开始，对 30 天内聊过的 boss 重复开聊。
 *
 * 这类「功能没了但不报错」的缺陷只能靠断言**集合被灌进了什么**来守住。
 */

const getNotSuitMarkRecordsInLastSomeDays = vi.hoisted(() => vi.fn(async () => [] as any[]))
const getChatStartupRecordsInLastSomeDays = vi.hoisted(() => vi.fn(async () => [] as any[]))
const getBossIdsByJobIds = vi.hoisted(() => vi.fn(async () => [] as any[]))

vi.mock('./handlers.js', () => ({
  getNotSuitMarkRecordsInLastSomeDays,
  getChatStartupRecordsInLastSomeDays,
  getBossIdsByJobIds,
  saveJobInfoFromRecommendPage: vi.fn(),
  saveChatStartupRecord: vi.fn(),
  saveMarkAsNotSuitRecord: vi.fn(),
  saveJobHireStatusRecord: vi.fn(),
  saveUserInfo: vi.fn(),
  saveChatMessageRecord: vi.fn(),
  saveGptCompletionRequestRecord: vi.fn()
}))

import SqlitePlugin from './index.js'

/** 只捕获 mainFlowWillLaunch 那一个 tap，其余 hook 用空壳接住 */
function applyAndGetSeeder() {
  const taps: Array<(arg: unknown) => Promise<void>> = []
  const hook = () => ({ tap: vi.fn(), tapPromise: vi.fn(), call: vi.fn(), promise: vi.fn() })
  const hooks: Record<string, unknown> = new Proxy(
    {},
    {
      get(target: Record<string, unknown>, prop: string) {
        if (prop === 'mainFlowWillLaunch') {
          return {
            tapPromise: (_n: string, fn: (arg: unknown) => Promise<void>) => taps.push(fn)
          }
        }
        if (!(prop in target)) target[prop] = hook()
        return target[prop]
      }
    }
  )
  new SqlitePlugin('unused.db').apply(hooks)
  expect(taps, 'mainFlowWillLaunch 应当被 tap').toHaveLength(1)
  return taps[0]
}

const ALL_LOCAL = {
  jobNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
  jobNotActiveStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
  expectCityNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL
}

function sets() {
  return {
    blockJobNotSuit: new Set<string>(),
    blockBossNotActive: new Set<string>(),
    blockBossNotNewChat: new Set<string>()
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  getNotSuitMarkRecordsInLastSomeDays.mockResolvedValue([])
  getChatStartupRecordsInLastSomeDays.mockResolvedValue([])
  getBossIdsByJobIds.mockResolvedValue([])
})

describe('跨轮次回灌', () => {
  it('三个策略均非 MARK_AS_NOT_SUIT_ON_LOCAL 时不进入主体', async () => {
    const seed = applyAndGetSeeder()
    const s = sets()
    await seed({
      jobNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
      jobNotActiveStrategy: MarkAsNotSuitOp.NO_OP,
      expectCityNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
      ...s
    })
    expect(getNotSuitMarkRecordsInLastSomeDays).not.toHaveBeenCalled()
    expect(s.blockJobNotSuit.size).toBe(0)
  })

  it('取近 7 天标记记录，按 markReason 灌入 blockJobNotSuit', async () => {
    getNotSuitMarkRecordsInLastSomeDays.mockResolvedValue([
      { encryptJobId: 'job-notsuit', markReason: MarkAsNotSuitReason.JOB_NOT_SUIT },
      { encryptJobId: 'job-inactive', markReason: MarkAsNotSuitReason.BOSS_INACTIVE },
      { encryptJobId: 'job-city', markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT },
      { encryptJobId: 'job-other', markReason: 999 }
    ])
    const seed = applyAndGetSeeder()
    const s = sets()
    await seed({ ...ALL_LOCAL, ...s })

    expect(getNotSuitMarkRecordsInLastSomeDays).toHaveBeenCalledWith(null, 7)
    expect([...s.blockJobNotSuit].sort()).toEqual(['job-city', 'job-inactive', 'job-notsuit'])
    expect(s.blockJobNotSuit.has('job-other'), '未登记的 markReason 不应灌入').toBe(false)
  })

  it('某一策略为 NO_OP 时，它对应的 markReason 不灌入', async () => {
    getNotSuitMarkRecordsInLastSomeDays.mockResolvedValue([
      { encryptJobId: 'job-city', markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT }
    ])
    const seed = applyAndGetSeeder()
    const s = sets()
    await seed({
      ...ALL_LOCAL,
      expectCityNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
      ...s
    })
    expect(s.blockJobNotSuit.has('job-city')).toBe(false)
  })

  it('取近 30 天开聊记录，查出 boss 并灌入 blockBossNotNewChat', async () => {
    getChatStartupRecordsInLastSomeDays.mockResolvedValue([
      { encryptJobId: 'j1' },
      { encryptJobId: 'j2' }
    ])
    getBossIdsByJobIds.mockResolvedValue([{ encryptBossId: 'boss-1' }, { encryptBossId: 'boss-2' }])
    const seed = applyAndGetSeeder()
    const s = sets()
    await seed({ ...ALL_LOCAL, ...s })

    expect(getChatStartupRecordsInLastSomeDays).toHaveBeenCalledWith(null, 30)
    expect(getBossIdsByJobIds).toHaveBeenCalledWith(null, ['j1', 'j2'])
    expect([...s.blockBossNotNewChat].sort()).toEqual(['boss-1', 'boss-2'])
  })

  it('岗位 id 每 200 个一批查询', async () => {
    const ids = Array.from({ length: 450 }, (_, i) => `j${i}`)
    getChatStartupRecordsInLastSomeDays.mockResolvedValue(ids.map((encryptJobId) => ({ encryptJobId })))
    const seed = applyAndGetSeeder()
    await seed({ ...ALL_LOCAL, ...sets() })

    expect(getBossIdsByJobIds).toHaveBeenCalledTimes(3)
    expect(getBossIdsByJobIds.mock.calls[0][1]).toHaveLength(200)
    expect(getBossIdsByJobIds.mock.calls[1][1]).toHaveLength(200)
    expect(getBossIdsByJobIds.mock.calls[2][1]).toHaveLength(50)
  })

  it('无开聊记录时不去查 boss', async () => {
    const seed = applyAndGetSeeder()
    await seed({ ...ALL_LOCAL, ...sets() })
    expect(getBossIdsByJobIds).not.toHaveBeenCalled()
  })
})
