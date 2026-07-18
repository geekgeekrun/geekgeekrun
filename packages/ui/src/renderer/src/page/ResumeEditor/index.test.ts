import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ElMessageBox } from 'element-plus'
import ResumeEditor from './index.vue'

// element-plus 的命令式 API（ElMessageBox）与被 import 的组件（ElForm/ElButton/ElAlert）
// 在 happy-dom 下用轻量替身，避免 teleport/popper/样式副作用。
vi.mock('element-plus', () => {
  return {
    ElForm: {
      name: 'ElForm',
      template: '<form><slot /></form>',
      methods: {
        validate() {
          return Promise.resolve(true)
        }
      }
    },
    ElButton: {
      name: 'ElButton',
      props: ['disabled', 'type', 'icon', 'loading'],
      emits: ['click'],
      template: `<button :disabled="disabled" @click="$emit('click', $event)"><slot /></button>`
    },
    ElAlert: {
      name: 'ElAlert',
      template: '<div class="el-alert"><slot /></div>'
    },
    ElMessageBox: {
      confirm: vi.fn()
    },
    ElMessage: Object.assign(vi.fn(), {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn()
    })
  }
})

// 未在 script 中 import、依赖全局注册的组件用透传替身。
const passthroughInput = {
  name: 'ElInput',
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`
}
const passthroughSlot = (name: string) => ({ name, props: ['label'], template: '<div><slot /></div>' })

const invoke = vi.fn()
const send = vi.fn()

function fullResume(over: Record<string, unknown> = {}) {
  return {
    name: '张三',
    workYearDesc: '5年',
    expectJob: '前端工程师',
    userDescription: '个人优势描述',
    expectSalary: ['20', '30'],
    geekWorkExpList: [
      {
        company: 'A公司',
        positionName: '前端',
        startYearMon: '',
        endYearMon: '',
        performance: '',
        workDescription: ''
      }
    ],
    geekProjExpList: [
      {
        name: 'P项目',
        roleName: '负责人',
        startYearMon: '',
        endYearMon: '',
        performance: '',
        projectDescription: ''
      }
    ],
    ...over
  }
}

function mountEditor() {
  return mount(ResumeEditor, {
    global: {
      stubs: {
        ElInput: passthroughInput,
        ElFormItem: passthroughSlot('ElFormItem'),
        ElDatePicker: passthroughInput
      }
    }
  })
}

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue(null)
  send.mockReset()
  ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockReset()
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ResumeEditor', () => {
  it('挂载时通过 fetch-resume-content 拉取并回填简历内容', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content') return Promise.resolve(fullResume())
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('fetch-resume-content')
    const vm = wrapper.vm as any
    expect(vm.formContent.name).toBe('张三')
    expect(vm.formContent.geekWorkExpList[0].company).toBe('A公司')
    expect(vm.formContent.geekProjExpList[0].name).toBe('P项目')
  })

  it('fetch 返回 null 时保留空白默认表单（各含一条空经历）', async () => {
    invoke.mockResolvedValue(null)
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.formContent.name).toBe('')
    expect(vm.formContent.geekWorkExpList).toHaveLength(1)
    expect(vm.formContent.geekProjExpList).toHaveLength(1)
  })

  it('fetch 抛错时回退到空白默认表单', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content') return Promise.reject(new Error('io'))
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.formContent.geekWorkExpList).toHaveLength(1)
    expect(vm.formContent.geekProjExpList).toHaveLength(1)
  })

  it('回填时对非法的期望薪资进行清洗（非数字置空，缺失补 [空,空]）', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content')
        return Promise.resolve(fullResume({ expectSalary: ['abc', '15'] }))
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.formContent.expectSalary[0]).toBe('')
    expect(vm.formContent.expectSalary[1]).toBe('15')
  })

  it('点击“取消”通过 IPC 发送 close-resume-editor', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const cancelBtn = wrapper.findAll('button').find((b) => b.text().includes('取消'))
    expect(cancelBtn).toBeTruthy()
    await cancelBtn!.trigger('click')
    expect(send).toHaveBeenCalledWith('close-resume-editor')
  })

  it('addWorkExp / addProjExp 追加空经历条目', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addWorkExp()
    vm.addProjExp()
    expect(vm.formContent.geekWorkExpList).toHaveLength(2)
    expect(vm.formContent.geekProjExpList).toHaveLength(2)
  })

  it('moveWorkExpDown / removeWorkExp 调整与删除工作经历', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content')
        return Promise.resolve(
          fullResume({
            geekWorkExpList: [
              { company: 'C1', positionName: '', startYearMon: '', endYearMon: '', performance: '', workDescription: '' },
              { company: 'C2', positionName: '', startYearMon: '', endYearMon: '', performance: '', workDescription: '' }
            ]
          })
        )
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.moveWorkExpDown(0)
    expect(vm.formContent.geekWorkExpList[0].company).toBe('C2')
    expect(vm.formContent.geekWorkExpList[1].company).toBe('C1')
    vm.removeWorkExp(0)
    expect(vm.formContent.geekWorkExpList).toHaveLength(1)
    expect(vm.formContent.geekWorkExpList[0].company).toBe('C1')
  })

  it('moveWorkExpUp 上移工作经历', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content')
        return Promise.resolve(
          fullResume({
            geekWorkExpList: [
              { company: 'W1', positionName: '', startYearMon: '', endYearMon: '', performance: '', workDescription: '' },
              { company: 'W2', positionName: '', startYearMon: '', endYearMon: '', performance: '', workDescription: '' }
            ]
          })
        )
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.moveWorkExpUp(1)
    expect(vm.formContent.geekWorkExpList[0].company).toBe('W2')
    expect(vm.formContent.geekWorkExpList[1].company).toBe('W1')
  })

  it('项目经历的增/移/删（addProjExp/moveProjExpUp/moveProjExpDown/removeProjExp）', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'fetch-resume-content')
        return Promise.resolve(
          fullResume({
            geekProjExpList: [
              { name: 'PA', roleName: '', startYearMon: '', endYearMon: '', performance: '', projectDescription: '' },
              { name: 'PB', roleName: '', startYearMon: '', endYearMon: '', performance: '', projectDescription: '' }
            ]
          })
        )
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.moveProjExpDown(0)
    expect(vm.formContent.geekProjExpList.map((p: any) => p.name)).toEqual(['PB', 'PA'])
    vm.moveProjExpUp(1)
    expect(vm.formContent.geekProjExpList.map((p: any) => p.name)).toEqual(['PA', 'PB'])
    vm.removeProjExp(1)
    expect(vm.formContent.geekProjExpList.map((p: any) => p.name)).toEqual(['PA'])
  })

  it('内容充足时点击“确定”直接调用 save-resume-content（不弹确认框）', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    // 让 markdown 长度 > 800 => resumeContentEnoughDetect 为真
    vm.formContent.userDescription = 'x'.repeat(900)
    vm.formContent.geekWorkExpList[0].company = 'A公司'
    vm.formContent.geekProjExpList[0].name = 'P项目'
    await flushPromises()
    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('确定'))
    await submitBtn!.trigger('click')
    await flushPromises()
    expect(ElMessageBox.confirm).not.toHaveBeenCalled()
    const saveCall = invoke.mock.calls.find((c) => c[0] === 'save-resume-content')
    expect(saveCall).toBeTruthy()
    expect(saveCall![1].userDescription).toHaveLength(900)
  })

  it('内容不足且用户在确认框点“继续保存”时才保存', async () => {
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockResolvedValue('confirm')
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.name = '短'
    await vm.handleSubmit()
    await flushPromises()
    expect(ElMessageBox.confirm).toHaveBeenCalled()
    expect(invoke.mock.calls.some((c) => c[0] === 'save-resume-content')).toBe(true)
  })

  it('内容不足且用户在确认框取消时不保存', async () => {
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('cancel'))
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.name = '短'
    await vm.handleSubmit()
    await flushPromises()
    expect(ElMessageBox.confirm).toHaveBeenCalled()
    expect(invoke.mock.calls.some((c) => c[0] === 'save-resume-content')).toBe(false)
  })
})
