import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import ReadNoReplyReminderLlmMock from './index.vue'

// sleep 立即 resolve，避免发送后的滚动等待造成不稳定。
vi.mock('@geekgeekrun/utils/sleep.mjs', () => ({
  sleep: () => Promise.resolve()
}))

// ElMessage 命令式 API 替身。
vi.mock('element-plus', () => ({
  ElMessage: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn()
  })
}))

const invoke = vi.fn()
const send = vi.fn()

const stubSlot = (name: string) => ({
  name,
  props: ['modelValue', 'value', 'label', 'disabled', 'loading'],
  emits: ['update:modelValue', 'click'],
  template: `<div @click="$emit('click', $event)"><slot /><slot name="description" /></div>`
})

async function mountPage(query: string) {
  // searchParams 在组件 setup（挂载）时读取，挂载前设置好 location 即可。
  vi.stubGlobal('location', new URL(`http://localhost/${query}`))
  const wrapper = mount(ReadNoReplyReminderLlmMock, {
    global: {
      stubs: {
        ElSelect: stubSlot('ElSelect'),
        ElOption: stubSlot('ElOption'),
        ElEmpty: stubSlot('ElEmpty'),
        ElButton: {
          name: 'ElButton',
          props: ['loading', 'type'],
          emits: ['click'],
          template: `<button @click="$emit('click', $event)"><slot /></button>`
        }
      }
    }
  })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  invoke.mockReset()
  send.mockReset()
  invoke.mockImplementation((channel: string) => {
    if (channel === 'get-llm-config-for-test') {
      return Promise.resolve([{ id: 'id1', model: 'gpt-x', enabled: true, providerApiSecret: 'sk-abcd1234' }])
    }
    if (channel === 'request-llm-for-test') {
      return Promise.resolve({
        responseText: 'LLM回复内容',
        usedLlmConfig: { model: 'gpt-x', providerCompleteApiUrl: '' }
      })
    }
    return Promise.resolve(null)
  })
  ;(ElMessage.error as ReturnType<typeof vi.fn>).mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ReadNoReplyReminderLlmMock', () => {
  it('挂载时拉取可用于测试的 LLM 配置列表', async () => {
    const wrapper = await mountPage('?openContentSource=1')
    expect(invoke).toHaveBeenCalledWith('get-llm-config-for-test')
    const vm = wrapper.vm as any
    // 渲染列表首项为“随机使用一个模型”，其后追加返回的配置
    expect(vm.llmConfigListForRender[0].model).toBe('随机使用一个模型')
    expect(vm.llmConfigListForRender[1].model).toBe('gpt-x')
  })

  it('开场白来源为常量时：首次发送推入常量文案且不请求 LLM', async () => {
    const wrapper = await mountPage('?openContentSource=1&rechatContentSource=1')
    const vm = wrapper.vm as any
    await vm.sendLlmGeneratedContent()
    await flushPromises()
    expect(vm.messageList).toHaveLength(1)
    expect(vm.messageList[0].usedLlmConfig).toBe('未使用大模型')
    expect(invoke.mock.calls.some((c) => c[0] === 'request-llm-for-test')).toBe(false)
  })

  it('开场白来源为 LLM 时：首次发送请求 request-llm-for-test 并渲染回复', async () => {
    const wrapper = await mountPage('?openContentSource=2&rechatContentSource=2')
    const vm = wrapper.vm as any
    await vm.sendLlmGeneratedContent()
    await flushPromises()
    const call = invoke.mock.calls.find((c) => c[0] === 'request-llm-for-test')
    expect(call).toBeTruthy()
    expect(call![1]).toMatchObject({ messageList: [], llmConfigIdForPick: null })
    expect(vm.messageList).toHaveLength(1)
    expect(vm.messageList[0].text).toBe('LLM回复内容')
    expect(wrapper.text()).toContain('LLM回复内容')
  })

  it('已选定模型时 llmConfigIdForPick 传入所选 id', async () => {
    const wrapper = await mountPage('?openContentSource=2')
    const vm = wrapper.vm as any
    vm.selectedLlmConfig = 'id1'
    await flushPromises()
    await vm.sendLlmGeneratedContent()
    await flushPromises()
    const call = invoke.mock.calls.find((c) => c[0] === 'request-llm-for-test')
    expect(call![1].llmConfigIdForPick).toEqual(['id1'])
  })

  it('续聊来源为表情时：非首条发送推入图片消息', async () => {
    const wrapper = await mountPage('?openContentSource=1&rechatContentSource=1')
    const vm = wrapper.vm as any
    await vm.sendLlmGeneratedContent() // 第 1 条：常量
    await flushPromises()
    await vm.sendLlmGeneratedContent() // 第 2 条：表情图片
    await flushPromises()
    expect(vm.messageList).toHaveLength(2)
    expect(vm.messageList[1].type).toBe('image')
  })

  it('续聊来源为 LLM 时：非首条发送请求 request-llm-for-test（携带最近上下文）', async () => {
    const wrapper = await mountPage('?openContentSource=1&rechatContentSource=2')
    const vm = wrapper.vm as any
    await vm.sendLlmGeneratedContent() // 第 1 条：常量
    await flushPromises()
    invoke.mockClear()
    await vm.sendLlmGeneratedContent() // 第 2 条：走 LLM
    await flushPromises()
    const call = invoke.mock.calls.find((c) => c[0] === 'request-llm-for-test')
    expect(call).toBeTruthy()
    expect(Array.isArray(call![1].messageList)).toBe(true)
    expect(call![1].messageList.length).toBeLessThanOrEqual(8)
  })

  it('LLM 请求失败时提示错误且退出 loading 态', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'get-llm-config-for-test') return Promise.resolve([])
      if (channel === 'request-llm-for-test') return Promise.reject(new Error('unavailable'))
      return Promise.resolve(null)
    })
    const wrapper = await mountPage('?openContentSource=2')
    const vm = wrapper.vm as any
    await vm.sendLlmGeneratedContent()
    await flushPromises()
    expect(ElMessage.error).toHaveBeenCalled()
    expect(vm.isLoading).toBe(false)
    expect(vm.messageList).toHaveLength(0)
  })

  it('closeWindow 通过 IPC 通知关闭窗口', async () => {
    const wrapper = await mountPage('?openContentSource=1')
    ;(wrapper.vm as any).closeWindow()
    expect(send).toHaveBeenCalledWith('close-read-no-reply-reminder-llm-mock-window')
  })
})
