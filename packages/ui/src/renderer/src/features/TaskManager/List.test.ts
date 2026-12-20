import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import List from './List.vue'
import { useTaskManagerStore } from '@renderer/store'

const invoke = vi.fn()

// 用轻量替身替换 Item.vue，避免其内部依赖并方便计数
const ItemStub = {
  name: 'TaskManagerItem',
  props: ['task'],
  template: '<div class="task-item-stub">{{ task.workerId }}</div>'
}

function mountList() {
  return mount(List, {
    global: {
      stubs: { TaskManagerItem: ItemStub }
    }
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  setActivePinia(createPinia())
  invoke.mockReset()
  invoke.mockResolvedValue({ workers: [] })
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('TaskManager/List', () => {
  it('runningTasks 为空时不渲染任何任务项', () => {
    const wrapper = mountList()
    expect(wrapper.findAll('.task-item-stub')).toHaveLength(0)
  })

  it('按 store.runningTasks 渲染对应数量的任务项', async () => {
    const wrapper = mountList()
    // 先让 store setup 里的初始异步拉取（invoke -> {workers:[]}）落定，避免覆盖
    await flushPromises()
    const store = useTaskManagerStore()
    store.runningTasks = [{ workerId: 'a' }, { workerId: 'b' }, { workerId: 'c' }]
    await wrapper.vm.$nextTick()
    const items = wrapper.findAll('.task-item-stub')
    expect(items).toHaveLength(3)
    expect(wrapper.text()).toContain('a')
    expect(wrapper.text()).toContain('c')
  })

  it('store 更新后列表随之更新', async () => {
    const wrapper = mountList()
    await flushPromises()
    const store = useTaskManagerStore()
    expect(wrapper.findAll('.task-item-stub')).toHaveLength(0)

    store.runningTasks = [{ workerId: 'only' }]
    await wrapper.vm.$nextTick()
    expect(wrapper.findAll('.task-item-stub')).toHaveLength(1)
  })
})
