import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AiTextField from './AiTextField.vue'

vi.mock('element-plus', () => ({
  ElButton: {
    name: 'ElButton',
    props: ['disabled', 'loading', 'type', 'link', 'size'],
    emits: ['click'],
    template: `<button :disabled="disabled" @click="$emit('click', $event)"><slot /></button>`
  },
  ElInput: {
    name: 'ElInput',
    props: ['modelValue', 'type', 'autosize', 'disabled', 'readonly', 'maxlength', 'placeholder'],
    emits: ['update:modelValue'],
    template: `<input :value="modelValue" :disabled="disabled" @input="$emit('update:modelValue', $event.target.value)" />`
  },
  ElDialog: {
    name: 'ElDialog',
    props: ['modelValue', 'title'],
    template: `<div class="el-dialog"><slot /><slot name="footer" /></div>`
  },
  ElAlert: {
    name: 'ElAlert',
    props: ['title', 'type', 'closable'],
    template: `<div class="el-alert">{{ title }}</div>`
  },
  ElTooltip: {
    name: 'ElTooltip',
    template: `<span><slot /></span>`
  }
}))

const invoke = vi.fn()

function mountField(over: Record<string, unknown> = {}) {
  return mount(AiTextField, {
    props: {
      modelValue: '熟悉 Vue',
      fieldLabel: '个人优势',
      context: { 公司: 'ACME' },
      ...over
    }
  })
}

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue({ text: '改写后的内容' })
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AiTextField', () => {
  it('内容为空时禁用全部 AI 动作', () => {
    const wrapper = mountField({ modelValue: '   ' })
    const vm = wrapper.vm as any
    expect(vm.canUse).toBe(false)
  })

  it('点击润色发起请求并展示结果', async () => {
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startFixed('polish')
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('resume-editor:edit-field', {
      action: 'polish',
      fieldLabel: '个人优势',
      text: '熟悉 Vue',
      instruction: '',
      context: { 公司: 'ACME' }
    })
    expect(vm.result).toBe('改写后的内容')
    expect(vm.dialogVisible).toBe(true)
  })

  it('应用结果时向父组件发出 update:modelValue', async () => {
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startFixed('polish')
    await flushPromises()
    vm.apply()
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['改写后的内容'])
    expect(vm.dialogVisible).toBe(false)
  })

  it('取消不向父组件写回内容', async () => {
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startFixed('polish')
    await flushPromises()
    vm.dialogVisible = false
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('失败时展示可读错误且不写回', async () => {
    invoke.mockRejectedValue(new Error('LLM_CONFIG_MISSING'))
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startFixed('polish')
    await flushPromises()
    expect(vm.error).toContain('配置大语言模型')
    expect(vm.result).toBe('')
    expect(wrapper.emitted('update:modelValue')).toBeUndefined()
  })

  it('AI 编辑：要求为空不发请求，填写后按自定义要求发送', async () => {
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startCustom()
    await vm.generate()
    expect(invoke).not.toHaveBeenCalled()

    vm.instruction = '突出量化成果'
    await vm.generate()
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith(
      'resume-editor:edit-field',
      expect.objectContaining({ action: 'custom', instruction: '突出量化成果' })
    )
  })

  it('生成中 loading 为真，完成后复位', async () => {
    let resolveFn: (value: unknown) => void = () => {}
    invoke.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFn = resolve
        })
    )
    const wrapper = mountField()
    const vm = wrapper.vm as any
    vm.startFixed('expand')
    expect(vm.loading).toBe(true)
    resolveFn({ text: '扩写后的内容' })
    await flushPromises()
    expect(vm.loading).toBe(false)
    expect(vm.result).toBe('扩写后的内容')
  })
})
