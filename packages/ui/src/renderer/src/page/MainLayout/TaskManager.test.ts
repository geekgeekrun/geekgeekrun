import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import TaskManager from './TaskManager.vue'
import { useTaskManagerStore } from '@renderer/store'

const invoke = vi.fn()

// 轻量替身替换 Item.vue，避免其内部依赖并方便计数
const ItemStub = {
  name: 'TaskManagerItem',
  props: ['task'],
  template: '<div class="task-item-stub">{{ task.workerId }}</div>'
}

function mountTaskManager() {
  return mount(TaskManager, {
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

describe('MainLayout/TaskManager', () => {
  it('包裹 TaskManagerList，空任务时不渲染任务项', async () => {
    const wrapper = mountTaskManager()
    await flushPromises()
    expect(wrapper.findAll('.task-item-stub')).toHaveLength(0)
  })

  it('按 store.runningTasks 渲染任务项', async () => {
    const wrapper = mountTaskManager()
    await flushPromises()
    const store = useTaskManagerStore()
    store.runningTasks = [{ workerId: 'a' }, { workerId: 'b' }]
    await wrapper.vm.$nextTick()
    const items = wrapper.findAll('.task-item-stub')
    expect(items).toHaveLength(2)
    expect(wrapper.text()).toContain('a')
    expect(wrapper.text()).toContain('b')
  })
})
