import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import FirstRunReadme from './index.vue'

// sleep 立即 resolve，避免 handleCancel 中的 500ms 等待造成慢/不稳定。
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({
  sleep: () => Promise.resolve()
}))

// ElCheckbox/ElCheckboxGroup 被 import；ElMessage 命令式；均替身。
vi.mock('element-plus', () => ({
  ElCheckbox: { name: 'ElCheckbox', props: ['label'], template: '<label><slot /></label>' },
  ElCheckboxGroup: {
    name: 'ElCheckboxGroup',
    props: ['modelValue'],
    template: '<div><slot /></div>'
  },
  ElMessage: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn()
  })
}))

const send = vi.fn()

function mountPage() {
  return mount(FirstRunReadme, {
    global: {
      stubs: {
        ElButton: {
          name: 'ElButton',
          emits: ['click'],
          template: `<button @click="$emit('click', $event)"><slot /></button>`
        },
        ElLink: {
          name: 'ElLink',
          emits: ['click'],
          template: `<a href="#" @click="$emit('click', $event)"><slot /></a>`
        }
      }
    }
  })
}

beforeEach(() => {
  send.mockReset()
  ;(ElMessage.warning as ReturnType<typeof vi.fn>).mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('FirstRunReadme', () => {
  it('未读完（勾选不足 10 条）时点击同意会提示且不发送同意 IPC', async () => {
    const wrapper = mountPage()
    const vm = wrapper.vm as any
    vm.readmeItemCheckStatusList = [0, 1, 2]
    await flushPromises()
    vm.handleSubmit()
    await flushPromises()
    expect(ElMessage.warning).toHaveBeenCalled()
    const warnArg = (ElMessage.warning as ReturnType<typeof vi.fn>).mock.calls[0][0]
    expect(warnArg.message).toContain('7') // 还剩 10 - 3 = 7 条
    expect(send).not.toHaveBeenCalledWith('first-launch-notice-approve')
    // 未读项被标红
    expect(Object.keys(vm.unreadItemsAfterClickSubmit)).toHaveLength(7)
  })

  it('勾选满 10 条后点击同意发送 first-launch-notice-approve', async () => {
    const wrapper = mountPage()
    const vm = wrapper.vm as any
    vm.readmeItemCheckStatusList = Array.from({ length: 10 }, (_, i) => i)
    await flushPromises()
    vm.handleSubmit()
    await flushPromises()
    expect(send).toHaveBeenCalledWith('first-launch-notice-approve')
    expect(ElMessage.warning).not.toHaveBeenCalled()
  })

  it('勾选变化会清除对应的未读标记', async () => {
    const wrapper = mountPage()
    const vm = wrapper.vm as any
    vm.readmeItemCheckStatusList = []
    await flushPromises()
    vm.handleSubmit() // 全部标为未读
    await flushPromises()
    expect(vm.unreadItemsAfterClickSubmit[0]).toBe(true)
    vm.handleReadmeItemCheckStatusListChange([0, 1])
    expect(vm.unreadItemsAfterClickSubmit[0]).toBeUndefined()
    expect(vm.unreadItemsAfterClickSubmit[1]).toBeUndefined()
    expect(vm.unreadItemsAfterClickSubmit[2]).toBe(true)
  })

  it('点击 BOSS 用户协议链接打开外链', async () => {
    const wrapper = mountPage()
    const link = wrapper.find('a')
    await link.trigger('click')
    expect(send).toHaveBeenCalledWith(
      'open-external-link',
      'https://about.zhipin.com/agreement/'
    )
  })

  it('点击退出程序（handleCancel）关闭窗口', async () => {
    const closeSpy = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mountPage()
    await (wrapper.vm as any).handleCancel()
    expect(closeSpy).toHaveBeenCalled()
    closeSpy.mockRestore()
  })
})
