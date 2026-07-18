import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import Item from './Item.vue'

const invoke = vi.fn()

const baseTask = {
  workerId: 'worker-123',
  status: 'running',
  restartCount: 2,
  uptime: 42000,
  command: 'node',
  args: ['main.mjs', '--flag'],
  pid: 9876,
  screenshot: 'data:image/png;base64,AAAA',
  screenshotAt: '2024-01-02T03:04:05.000Z'
}

function mountItem(task = baseTask) {
  return mount(Item, {
    props: { task },
    global: { plugins: [ElementPlus] }
  })
}

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue(undefined)
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('TaskManager/Item', () => {
  it('渲染任务的关键字段', () => {
    const wrapper = mountItem()
    const text = wrapper.text()
    expect(text).toContain('worker-123')
    expect(text).toContain('running')
    expect(text).toContain('2') // restartCount
    expect(text).toContain('42000') // uptime
    expect(text).toContain('node main.mjs --flag') // command + args
    expect(text).toContain('9876') // pid
  })

  it('渲染截图 img 的 src', () => {
    const wrapper = mountItem()
    const img = wrapper.find('img')
    expect(img.exists()).toBe(true)
    expect(img.attributes('src')).toBe('data:image/png;base64,AAAA')
  })

  it('有 screenshotAt 时格式化时间；无 uptime 时显示占位', () => {
    const wrapper = mountItem({ ...baseTask, uptime: undefined })
    expect(wrapper.text()).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
    expect(wrapper.text()).toContain('- 毫秒')
  })

  it('无 screenshotAt 时显示 “ - ” 占位', () => {
    const wrapper = mountItem({ ...baseTask, screenshotAt: null })
    expect(wrapper.text()).toContain('-')
  })

  it('点击“结束任务”通过 ipcRenderer 调用 stop-task', async () => {
    const wrapper = mountItem()
    await wrapper.find('button').trigger('click')
    expect(invoke).toHaveBeenCalledWith('stop-task', 'worker-123')
  })
})
