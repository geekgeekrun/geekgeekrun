import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import JobSourceDragOrderer from './index.vue'

// vuedraggable 依赖 SortableJS + 真实 DOM 拖拽，用替身仅渲染 #item 插槽，
// 从而暴露组件的展示与数据处理逻辑（提示文案 / 增删关键词）。
const DraggableStub = {
  name: 'draggable',
  props: ['modelValue', 'list', 'group', 'componentData', 'handle'],
  emits: ['update:model-value', 'start', 'end'],
  template: `<ul class="draggable-stub"><template
      v-for="(element, index) in (modelValue || list || [])"
      :key="index"
    ><slot name="item" :element="element" :index="index" /></template></ul>`
}

function mountOrderer(modelValue: unknown[]) {
  return mount(JobSourceDragOrderer, {
    props: { modelValue },
    global: {
      plugins: [ElementPlus],
      stubs: { draggable: DraggableStub }
    }
  })
}

beforeEach(() => {
  vi.stubGlobal('electron', { ipcRenderer: { send: vi.fn() } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('JobSourceDragOrderer', () => {
  it('渲染各来源的 label', () => {
    const wrapper = mountOrderer([
      { type: 'recommend', label: '推荐职位', enabled: true },
      { type: 'expect', label: '期望职位', enabled: false },
      { type: 'search', label: '搜索找到的职位', enabled: false, children: [] }
    ])
    const text = wrapper.text()
    expect(text).toContain('推荐职位')
    expect(text).toContain('期望职位')
    expect(text).toContain('搜索找到的职位')
  })

  it('search 来源无关键词时提示“添加一个关键词后方可启用->”', () => {
    const wrapper = mountOrderer([
      { type: 'search', label: '搜索职位', enabled: false, children: [] }
    ])
    expect(wrapper.text()).toContain('添加一个关键词后方可启用')
  })

  it('点击“添加关键词”会为该来源追加空关键词并启用（addSearchKeyword 逻辑）', async () => {
    const model = [{ type: 'search', label: '搜索职位', enabled: false, children: [] }]
    const wrapper = mountOrderer(model)

    // 找到“添加关键词”按钮
    const addBtn = wrapper
      .findAll('button')
      .find((b) => b.text().includes('添加关键词'))
    expect(addBtn).toBeTruthy()
    await addBtn!.trigger('click')

    // 直接改的是 prop 对象（组件内 in-place 修改）
    expect(model[0].children).toHaveLength(1)
    expect(model[0].enabled).toBe(true)
    expect(model[0].children[0]).toMatchObject({ type: 'search-kw', enabled: true, keyword: '' })

    // 追加空项后提示文案变为“启用下方任一非空项后方可启用”
    expect(wrapper.text()).toContain('启用下方任一非空项后方可启用')
  })

  it('点击“删除”会移除对应关键词（removeSearchKeywordByIndex 逻辑）', async () => {
    const model = [
      {
        type: 'search',
        label: '搜索职位',
        enabled: true,
        children: [{ type: 'search-kw', enabled: true, keyword: 'java' }]
      }
    ]
    const wrapper = mountOrderer(model)
    const delBtn = wrapper.findAll('button').find((b) => b.text().includes('删除'))
    expect(delBtn).toBeTruthy()
    await delBtn!.trigger('click')
    expect(model[0].children).toHaveLength(0)
  })

  it('存在重复关键词时提示“重复项仅取第一个启用的项”', () => {
    const wrapper = mountOrderer([
      {
        type: 'search',
        label: '搜索职位',
        enabled: true,
        children: [
          { type: 'search-kw', enabled: true, keyword: 'java' },
          { type: 'search-kw', enabled: true, keyword: 'java' }
        ]
      }
    ])
    expect(wrapper.text()).toContain('重复项仅取第一个启用的项')
  })
})
