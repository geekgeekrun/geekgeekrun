import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessageBox } from 'element-plus'
import FilterAssetList from './FilterAssetList.vue'
import { gtagRenderer } from '@renderer/utils/gtag'
import {
  deleteFilterAsset,
  listFilterAssets,
  saveFilterAsset,
  useFilterAsset
} from './filter-assets'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

vi.mock('./filter-assets', () => ({
  listFilterAssets: vi.fn(),
  saveFilterAsset: vi.fn(),
  useFilterAsset: vi.fn(),
  deleteFilterAsset: vi.fn()
}))

const promptAsset = {
  id: 'p1',
  kind: 'prompt' as const,
  content: '只看北京的前端',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  lastUsedAt: new Date().toISOString()
}

const mocked = vi.mocked({
  listFilterAssets,
  saveFilterAsset,
  useFilterAsset,
  deleteFilterAsset
})

function mountList(
  scope: 'history' | 'favorite' = 'history',
  kind: 'prompt' | 'regex' | 'search' = 'prompt'
) {
  return mount(FilterAssetList, {
    props: { scope, kind, title: 'Prompt 历史' },
    global: { plugins: [ElementPlus] }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocked.listFilterAssets.mockResolvedValue([promptAsset])
  mocked.useFilterAsset.mockResolvedValue(promptAsset)
  mocked.saveFilterAsset.mockResolvedValue(promptAsset)
  mocked.deleteFilterAsset.mockResolvedValue(undefined)
})

describe('FilterAssetList', () => {
  it('加载并展示内容，回填时调用 use 并抛出事件', async () => {
    const wrapper = mountList()
    await flushPromises()
    expect(wrapper.text()).toContain('只看北京的前端')
    expect(wrapper.text()).toContain('回填')

    const useButton = wrapper.findAll('button').find((it) => it.text() === '回填')!
    await useButton.trigger('click')
    await flushPromises()
    expect(mocked.useFilterAsset).toHaveBeenCalledWith('history', 'p1')
    expect(wrapper.emitted('use')?.[0]?.[0]).toMatchObject({ id: 'p1' })
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_used',
      expect.objectContaining({ scene: 'filter-authoring', scope: 'history', kind: 'prompt' })
    )
  })

  it('历史记录可收藏到收藏表', async () => {
    const wrapper = mountList()
    await flushPromises()
    const favoriteButton = wrapper.findAll('button').find((it) => it.text() === '收藏')!
    await favoriteButton.trigger('click')
    await flushPromises()
    expect(mocked.saveFilterAsset).toHaveBeenCalledWith('favorite', 'prompt', '只看北京的前端')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_favorited',
      expect.objectContaining({ scene: 'filter-authoring', kind: 'prompt' })
    )
  })

  it('删除历史前确认，并刷新列表', async () => {
    vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue('confirm' as never)
    const wrapper = mountList()
    await flushPromises()
    const deleteButton = wrapper.findAll('button').find((it) => it.text() === '删除历史')!
    await deleteButton.trigger('click')
    await flushPromises()
    expect(mocked.deleteFilterAsset).toHaveBeenCalledWith('history', 'p1')
    expect(mocked.listFilterAssets).toHaveBeenCalledTimes(2)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_deleted',
      expect.objectContaining({ scene: 'filter-authoring', scope: 'history', kind: 'prompt' })
    )
  })

  it('收藏视图不显示“收藏”按钮，显示取消收藏', async () => {
    const wrapper = mountList('favorite')
    await flushPromises()
    expect(wrapper.text()).toContain('取消收藏')
    expect(wrapper.text()).not.toContain('收藏\n')
  })

  it('搜索条件记录展示来源/组合条件摘要并支持收藏', async () => {
    const searchAsset = {
      ...promptAsset,
      id: 's1',
      kind: 'search' as const,
      content: {
        jobSourceList: [
          { type: 'expect', enabled: true },
          {
            type: 'search',
            enabled: true,
            children: [{ type: 'search-kw', enabled: true, keyword: '前端' }]
          }
        ],
        combineRecommendJobFilterType: 2,
        staticCombineRecommendJobFilterConditions: [{ city: '杭州', salary: 406 }]
      }
    }
    mocked.listFilterAssets.mockResolvedValue([searchAsset])
    mocked.useFilterAsset.mockResolvedValue(searchAsset)
    const wrapper = mountList('history', 'search')
    await flushPromises()
    expect(wrapper.text()).toContain('职位来源')
    expect(wrapper.text()).toContain('关键词：前端')
    expect(wrapper.text()).toContain('杭州 / 薪资：20-50K')
    await wrapper.findAll('button').find((it) => it.text() === '收藏')!.trigger('click')
    await flushPromises()
    expect(mocked.saveFilterAsset).toHaveBeenCalledWith('favorite', 'search', searchAsset.content)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_favorited',
      expect.objectContaining({ scene: 'filter-authoring', kind: 'search' })
    )

    await wrapper.findAll('button').find((it) => it.text() === '回填')!.trigger('click')
    await flushPromises()
    expect(mocked.useFilterAsset).toHaveBeenCalledWith('history', 's1')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_used',
      expect.objectContaining({ scene: 'filter-authoring', scope: 'history', kind: 'search' })
    )
  })

  it('正则记录按字段摘要展示并可回填', async () => {
    const regexAsset = {
      ...promptAsset,
      id: 'r1',
      kind: 'regex' as const,
      content: { expectCityList: ['北京'], expectJobNameRegExpStr: '前端' }
    }
    mocked.listFilterAssets.mockResolvedValue([regexAsset])
    mocked.useFilterAsset.mockResolvedValue(regexAsset)
    const wrapper = mountList('favorite', 'regex')
    await flushPromises()
    expect(wrapper.text()).toContain('城市')
    expect(wrapper.text()).toContain('北京')
    expect(wrapper.text()).toContain('职位名称')
    await wrapper.findAll('button').find((it) => it.text() === '回填')!.trigger('click')
    await flushPromises()
    expect(mocked.useFilterAsset).toHaveBeenCalledWith('favorite', 'r1')
  })
})
