import { afterEach, describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import {
  filterAssetId,
  listFilterAssets,
  removeFilterAsset,
  saveFilterAsset,
  touchFilterAsset
} from './filter-library.service.js'

let dataSource: DataSource | null = null

afterEach(async () => {
  await dataSource?.destroy()
  dataSource = null
})

async function db() {
  dataSource = await initDb(':memory:')
  return dataSource
}

describe('filter-library.service', () => {
  it('相同 Prompt 在历史表内去重并刷新最后使用时间', async () => {
    const ds = await db()
    const first = await saveFilterAsset(ds, 'history', 'prompt', '只看北京')
    const second = await saveFilterAsset(ds, 'history', 'prompt', '只看北京')
    expect(second.id).toBe(first.id)
    expect(second.lastUsedAt.getTime()).toBeGreaterThanOrEqual(first.lastUsedAt.getTime())
    expect(await listFilterAssets(ds, 'history', 'prompt')).toHaveLength(1)
  })

  it('正则对象键序不同也落到同一个 id', async () => {
    const ds = await db()
    const first = await saveFilterAsset(ds, 'history', 'regex', {
      expectCityList: ['北京'],
      expectJobNameRegExpStr: '前端'
    })
    const second = await saveFilterAsset(ds, 'history', 'regex', {
      expectJobNameRegExpStr: '前端',
      expectCityList: ['北京']
    })
    expect(second.id).toBe(first.id)
    expect(first.kind).toBe('regex')
    expect(first.content).toEqual({
      expectCityList: ['北京'],
      expectJobNameRegExpStr: '前端'
    })
  })

  it('Prompt 与正则相同内容不互相冲突', async () => {
    const ds = await db()
    const prompt = await saveFilterAsset(ds, 'history', 'prompt', '{"a":1}')
    const regex = await saveFilterAsset(ds, 'history', 'regex', { a: 1 })
    expect(prompt.id).not.toBe(regex.id)
    expect(await listFilterAssets(ds, 'history', 'prompt')).toHaveLength(1)
    expect(await listFilterAssets(ds, 'history', 'regex')).toHaveLength(1)
  })

  it('历史与收藏分表，删除历史不影响收藏', async () => {
    const ds = await db()
    const history = await saveFilterAsset(ds, 'history', 'prompt', '只看上海')
    const favorite = await saveFilterAsset(ds, 'favorite', 'prompt', '只看上海')
    expect(favorite.id).toBe(history.id)
    expect(await removeFilterAsset(ds, 'history', history.id)).toBe(true)
    expect(await listFilterAssets(ds, 'history', 'prompt')).toHaveLength(0)
    expect(await listFilterAssets(ds, 'favorite', 'prompt')).toHaveLength(1)
  })

  it('回填刷新 lastUsedAt 并支持删除收藏', async () => {
    const ds = await db()
    const favorite = await saveFilterAsset(ds, 'favorite', 'regex', { a: 1 })
    const touched = await touchFilterAsset(ds, 'favorite', favorite.id)
    expect(touched?.lastUsedAt.getTime()).toBeGreaterThanOrEqual(favorite.lastUsedAt.getTime())
    expect(await removeFilterAsset(ds, 'favorite', favorite.id)).toBe(true)
    expect(await touchFilterAsset(ds, 'favorite', favorite.id)).toBeNull()
  })

  it('搜索条件对象按 canonical JSON 去重并与正则/Prompt 隔离', async () => {
    const ds = await db()
    const first = await saveFilterAsset(ds, 'history', 'search', {
      jobSourceList: [{ type: 'expect', enabled: true }],
      combineRecommendJobFilterType: 2
    })
    const second = await saveFilterAsset(ds, 'history', 'search', {
      combineRecommendJobFilterType: 2,
      jobSourceList: [{ type: 'expect', enabled: true }]
    })
    expect(second.id).toBe(first.id)
    expect(first.kind).toBe('search')
    expect(first.content).toEqual({
      jobSourceList: [{ type: 'expect', enabled: true }],
      combineRecommendJobFilterType: 2
    })
    expect(await listFilterAssets(ds, 'history', 'search')).toHaveLength(1)
    expect(await listFilterAssets(ds, 'history', 'regex')).toHaveLength(0)
    expect(await touchFilterAsset(ds, 'history', first.id)).toMatchObject({ kind: 'search' })
  })

  it('非法 kind/content 被拒绝', async () => {
    const ds = await db()
    await expect(saveFilterAsset(ds, 'history', 'other', 'x')).rejects.toThrow(
      'UNKNOWN_FILTER_ASSET_KIND'
    )
    await expect(saveFilterAsset(ds, 'history', 'prompt', '   ')).rejects.toThrow(
      'PROMPT_CONTENT_REQUIRED'
    )
    await expect(saveFilterAsset(ds, 'history', 'regex', 'x')).rejects.toThrow(
      'REGEX_CONTENT_OBJECT_REQUIRED'
    )
    await expect(saveFilterAsset(ds, 'history', 'search', 'x')).rejects.toThrow(
      'SEARCH_CONTENT_OBJECT_REQUIRED'
    )
    expect(filterAssetId('prompt', 'x')).toMatch(/^[0-9a-f]{64}$/)
  })
})
