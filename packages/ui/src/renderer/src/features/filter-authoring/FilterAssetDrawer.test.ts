import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import FilterAssetDrawer from './FilterAssetDrawer.vue'
import { gtagRenderer } from '@renderer/utils/gtag'
import { listFilterAssets, useFilterAsset } from './filter-assets'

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

const mocked = vi.mocked({ listFilterAssets, useFilterAsset })

type Scope = 'history' | 'favorite'
type Kind = 'prompt' | 'regex' | 'search'

function mountDrawer(props: { modelValue: boolean; scope: Scope; kind: Kind }) {
  return mount(FilterAssetDrawer, {
    props,
    global: { plugins: [ElementPlus] }
  })
}

// el-drawer 挂到 body 上，断言要看 document.body 而不是 wrapper
const bodyText = () => document.body.textContent ?? ''

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ''
  mocked.listFilterAssets.mockResolvedValue([promptAsset])
  mocked.useFilterAsset.mockResolvedValue(promptAsset)
})

describe('FilterAssetDrawer', () => {
  it('关闭时不拉数据；打开后才按 scope/kind 拉取', async () => {
    const wrapper = mountDrawer({ modelValue: false, scope: 'history', kind: 'regex' })
    await flushPromises()
    expect(mocked.listFilterAssets).not.toHaveBeenCalled()

    await wrapper.setProps({ modelValue: true })
    await flushPromises()
    expect(mocked.listFilterAssets).toHaveBeenCalledWith('history', 'regex')
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_drawer_opened',
      expect.objectContaining({ scene: 'filter-authoring', scope: 'history', kind: 'regex' })
    )
    wrapper.unmount()
  })

  it.each([
    ['history', 'regex', '历史记录 · 字符串/正则匹配', '历史字符串/正则'],
    ['favorite', 'regex', '收藏 · 字符串/正则匹配', '收藏的字符串/正则'],
    ['history', 'prompt', '历史记录 · AI匹配', 'Prompt 历史'],
    ['favorite', 'prompt', '收藏 · AI匹配', '收藏的 Prompt'],
    ['history', 'search', '历史记录 · 搜索条件', '搜索条件历史'],
    ['favorite', 'search', '收藏 · 搜索条件', '收藏的搜索条件']
  ] as const)('%s × %s：抽屉标题随筛选方式变化', async (scope, kind, title, listTitle) => {
    const wrapper = mountDrawer({ modelValue: true, scope, kind })
    await flushPromises()
    expect(bodyText()).toContain(title)
    expect(bodyText()).toContain(listTitle)
    expect(mocked.listFilterAssets).toHaveBeenCalledWith(scope, kind)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_asset_drawer_opened',
      expect.objectContaining({ scene: 'filter-authoring', scope, kind })
    )
    wrapper.unmount()
  })

  it('筛选方式变了再打开，展示的是另一类内容', async () => {
    const wrapper = mountDrawer({ modelValue: true, scope: 'history', kind: 'regex' })
    await flushPromises()
    await wrapper.setProps({ modelValue: false })
    await flushPromises()

    await wrapper.setProps({ kind: 'prompt', modelValue: true })
    await flushPromises()
    expect(mocked.listFilterAssets).toHaveBeenLastCalledWith('history', 'prompt')
    expect(bodyText()).toContain('Prompt 历史')
    wrapper.unmount()
  })

  it('回填：抛出 use 事件并关闭抽屉，让用户看到表单被填了什么', async () => {
    const wrapper = mountDrawer({ modelValue: true, scope: 'history', kind: 'prompt' })
    await flushPromises()
    const useButton = Array.from(document.body.querySelectorAll('button')).find(
      (it) => it.textContent?.trim() === '回填'
    )!
    useButton.click()
    await flushPromises()

    expect(wrapper.emitted('use')?.[0]?.[0]).toMatchObject({ id: 'p1' })
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([false])
    wrapper.unmount()
  })
})
