import { afterEach, describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { AiFilterVerificationCache } from '../entities/AiFilterVerificationCache.js'
import {
  AI_FILTER_VERIFICATION_CACHE_MAX_ENTRIES,
  AI_FILTER_VERIFICATION_CACHE_TTL_MS,
  batchGetAiFilterVerificationCache,
  pruneAiFilterVerificationCache,
  touchAiFilterVerificationCache,
  upsertAiFilterVerificationCache
} from './ai-filter-verification-cache.service.js'

let dataSource: DataSource | null = null

afterEach(async () => {
  await dataSource?.destroy()
  dataSource = null
})

async function db() {
  dataSource = await initDb(':memory:')
  return dataSource
}

function entry(cacheKey: string, overrides: Record<string, unknown> = {}) {
  return {
    cacheKey,
    stage: 'list',
    promptHash: 'prompt-hash',
    model: 'model-a',
    encryptJobId: `job-${cacheKey}`,
    jobHash: `job-hash-${cacheKey}`,
    decisionJson: JSON.stringify({ status: 'match', matchScore: 88 }),
    ...overrides
  }
}

describe('ai-filter-verification-cache.service', () => {
  it('迁移后表可用，上限为 10000 条、TTL 为 30 天', () => {
    expect(AI_FILTER_VERIFICATION_CACHE_MAX_ENTRIES).toBe(10000)
    expect(AI_FILTER_VERIFICATION_CACHE_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000)
  })

  it('相同 cacheKey 只保留一行，刷新判定与 lastUsedAt，保留 createdAt', async () => {
    const ds = await db()
    const createdAt = new Date(Date.now() - 60 * 60 * 1000)
    const updatedAt = new Date()
    await upsertAiFilterVerificationCache(
      ds,
      [entry('k1', { decisionJson: JSON.stringify({ status: 'match', matchScore: 60 }) })],
      createdAt
    )
    await upsertAiFilterVerificationCache(
      ds,
      [entry('k1', { decisionJson: JSON.stringify({ status: 'mismatch', matchScore: 20 }) })],
      updatedAt
    )
    const repo = ds.getRepository(AiFilterVerificationCache)
    const rows = await repo.find()
    expect(rows).toHaveLength(1)
    expect(JSON.parse(rows[0].decisionJson)).toEqual({
      status: 'mismatch',
      matchScore: 20
    })
    expect(rows[0].createdAt.getTime()).toBe(createdAt.getTime())
    expect(rows[0].lastUsedAt.getTime()).toBe(updatedAt.getTime())
  })

  it('批量读取返回命中项，并按节流更新 lastUsedAt/useCount', async () => {
    const ds = await db()
    const before = new Date(Date.now() - 2 * 60 * 60 * 1000)
    await upsertAiFilterVerificationCache(ds, [entry('k1'), entry('k2')], before)
    const now = new Date()
    const rows = await batchGetAiFilterVerificationCache(ds, ['k1', 'missing'], now)
    expect(rows.map((row) => row.cacheKey)).toEqual(['k1'])
    const stored = await ds.getRepository(AiFilterVerificationCache).findOneByOrFail({
      cacheKey: 'k1'
    })
    expect(stored.lastUsedAt.getTime()).toBe(now.getTime())
    expect(stored.useCount).toBe(1)
    const untouched = await ds.getRepository(AiFilterVerificationCache).findOneByOrFail({
      cacheKey: 'k2'
    })
    expect(untouched.useCount).toBe(0)
  })

  it('touch 刷新指定 key 的使用时间与次数', async () => {
    const ds = await db()
    const before = new Date(Date.now() - 2 * 60 * 60 * 1000)
    await upsertAiFilterVerificationCache(ds, [entry('k1')], before)
    const now = new Date()
    expect(await touchAiFilterVerificationCache(ds, ['k1'], now)).toBe(1)
    const stored = await ds.getRepository(AiFilterVerificationCache).findOneByOrFail({
      cacheKey: 'k1'
    })
    expect(stored.lastUsedAt.getTime()).toBe(now.getTime())
    expect(stored.useCount).toBe(1)
  })

  it('只落判定白名单字段，思考内容与密钥不会进缓存', async () => {
    const ds = await db()
    await upsertAiFilterVerificationCache(ds, [
      entry('k1', {
        decisionJson: JSON.stringify({
          status: 'match',
          matchScore: 90,
          explain: '匹配',
          thinkingContent: 'private reasoning',
          providerApiSecret: 'secret'
        })
      })
    ])
    const rows = await batchGetAiFilterVerificationCache(ds, ['k1'])
    expect(rows).toHaveLength(1)
    expect(rows[0].decisionJson).not.toContain('private reasoning')
    expect(rows[0].decisionJson).not.toContain('secret')
    expect(JSON.parse(rows[0].decisionJson)).toEqual({
      status: 'match',
      matchScore: 90,
      explain: '匹配'
    })
  })

  it('拒绝非法 stage 与非法 JSON', async () => {
    const ds = await db()
    await expect(
      upsertAiFilterVerificationCache(ds, [entry('k1', { stage: 'other' })])
    ).rejects.toThrow('stage 必须是 list 或 detail')
    await expect(
      upsertAiFilterVerificationCache(ds, [entry('k1', { decisionJson: '{oops' })])
    ).rejects.toThrow('decisionJson 不是合法 JSON')
  })

  it('清理 30 天未使用的条目', async () => {
    const ds = await db()
    await upsertAiFilterVerificationCache(ds, [entry('old'), entry('fresh')])
    const now = new Date()
    await ds
      .getRepository(AiFilterVerificationCache)
      .update(
        { cacheKey: 'old' },
        { lastUsedAt: new Date(now.getTime() - AI_FILTER_VERIFICATION_CACHE_TTL_MS - 1000) }
      )
    expect(await pruneAiFilterVerificationCache(ds, now)).toBe(1)
    const rows = await ds.getRepository(AiFilterVerificationCache).find()
    expect(rows.map((row) => row.cacheKey)).toEqual(['fresh'])
  })

  it('超过上限时按 lastUsedAt 淘汰最久未使用', async () => {
    const ds = await db()
    await upsertAiFilterVerificationCache(ds, [entry('a'), entry('b'), entry('c')])
    const repo = ds.getRepository(AiFilterVerificationCache)
    const now = new Date()
    await repo.update({ cacheKey: 'a' }, { lastUsedAt: new Date(now.getTime() - 3000) })
    await repo.update({ cacheKey: 'b' }, { lastUsedAt: new Date(now.getTime() - 2000) })
    await repo.update({ cacheKey: 'c' }, { lastUsedAt: new Date(now.getTime() - 1000) })
    expect(await pruneAiFilterVerificationCache(ds, now, { maxEntries: 2 })).toBe(1)
    const rows = await repo.find()
    expect(rows.map((row) => row.cacheKey).sort()).toEqual(['b', 'c'])
  })

  it('缓存读写不产生业务记录', async () => {
    const ds = await db()
    await upsertAiFilterVerificationCache(ds, [entry('k1')])
    await batchGetAiFilterVerificationCache(ds, ['k1'])
    const chatCount = await ds.query('SELECT COUNT(1) AS cnt FROM chat_startup_log')
    const markCount = await ds.query('SELECT COUNT(1) AS cnt FROM mark_as_not_suit_log')
    expect(Number(chatCount[0].cnt)).toBe(0)
    expect(Number(markCount[0].cnt)).toBe(0)
  })
})
