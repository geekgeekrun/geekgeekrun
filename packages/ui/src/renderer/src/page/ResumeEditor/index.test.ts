import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { ElMessage, ElMessageBox } from 'element-plus'
import ResumeEditor from './index.vue'
import { gtagRenderer } from '@renderer/utils/gtag'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

vi.mock('element-plus', () => {
  return {
    ElForm: {
      name: 'ElForm',
      template: '<form><slot /></form>',
      methods: {
        validate() {
          return Promise.resolve(true)
        },
        clearValidate() {}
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
    ElTooltip: {
      name: 'ElTooltip',
      template: `<span><slot /></span>`
    },
    ElMessageBox: {
      confirm: vi.fn(),
      prompt: vi.fn()
    },
    ElMessage: Object.assign(vi.fn(), {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn()
    })
  }
})

const passthroughInput = {
  name: 'ElInput',
  props: ['modelValue'],
  emits: ['update:modelValue'],
  template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`
}
const passthroughSlot = (name: string) => ({
  name,
  props: ['label'],
  template: '<div><slot /></div>'
})

const invoke = vi.fn()
const on = vi.fn()
const removeListener = vi.fn()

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

function entry(over: Record<string, unknown> = {}) {
  return {
    schemaVersion: 2,
    id: 'a',
    alias: '默认简历',
    name: '默认简历',
    createdAt: 1,
    updatedAt: 1,
    source: 'manual',
    content: fullResume(),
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

let library: ReturnType<typeof entry>[]

beforeEach(() => {
  invoke.mockReset()
  on.mockReset()
  removeListener.mockReset()
  ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockReset()
  ;(ElMessageBox.prompt as ReturnType<typeof vi.fn>).mockReset()
  library = [entry()]
  invoke.mockImplementation((channel: string, payload: any) => {
    switch (channel) {
      case 'resume-library:list':
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      case 'resume-library:save-entry': {
        const index = library.findIndex((item) => item.id === payload.id)
        if (index >= 0) library[index] = payload
        else library.push(payload)
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      }
      case 'resume-library:save-all':
        library = JSON.parse(JSON.stringify(payload))
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      case 'resume-library:delete':
        library = library.filter((item) => item.id !== payload)
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      case 'resume-library:rename':
        library = library.map((item) =>
          item.id === payload.id ? { ...item, alias: payload.alias, name: payload.alias } : item
        )
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      case 'resume-library:set-enabled':
        library = library.map((item) =>
          item.id === payload.id ? { ...item, enabled: payload.enabled } : item
        )
        return Promise.resolve(JSON.parse(JSON.stringify(library)))
      default:
        return Promise.resolve(null)
    }
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke, send: vi.fn(), on, removeListener } })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ResumeEditor 多简历', () => {
  it('挂载时读取简历库并回填首份简历', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(invoke).toHaveBeenCalledWith('resume-library:list')
    expect(vm.entries).toHaveLength(1)
    expect(vm.formContent.name).toBe('张三')
    expect(vm.formContent.geekWorkExpList[0].company).toBe('A公司')
    expect(on).toHaveBeenCalledWith('resume-editor:request-close', expect.any(Function))
  })

  it('空库时展示空态，不生成空白草稿', async () => {
    library = []
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.entries).toHaveLength(0)
    expect(vm.selectedId).toBe('')
    expect(wrapper.find('.resume-empty').exists()).toBe(true)
    expect(vm.formContent.geekWorkExpList).toHaveLength(1)
    expect(vm.formContent.geekProjExpList).toHaveLength(1)
  })

  it('读取失败时展示错误态，不生成可保存的空表单', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'resume-library:list') return Promise.reject(new Error('bad json'))
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    expect(vm.loadError).toContain('bad json')
  })

  it('新增简历生成未保存草稿并选中', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEntry()
    expect(vm.entries).toHaveLength(2)
    expect(vm.selectedId).toBe(vm.entries[1].id)
    expect(vm.entries[1].alias).toBe('简历1')
    expect(vm.isDirty(vm.entries[1])).toBe(false)
  })

  it('切换简历后表单指向对应条目，空草稿不显示蓝点', async () => {
    library = [
      entry(),
      entry({ id: 'b', alias: '第二份', name: '第二份', content: fullResume({ name: '李四' }) })
    ]
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.selectEntry('b')
    expect(vm.formContent.name).toBe('李四')
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('编辑后出现蓝点；恢复到上次保存后消失', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.name = '张三改'
    expect(vm.isDirty(vm.entries[0])).toBe(true)
    vm.restoreCurrent()
    expect(vm.formContent.name).toBe('张三')
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('保存只写当前条目并保持窗口打开（不触发关闭）', async () => {
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockResolvedValue('confirm')
    ;(ElMessage.success as ReturnType<typeof vi.fn>).mockClear()
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.formContent.name = '张三改'
    await vm.saveCurrent()
    await flushPromises()
    const saveCall = invoke.mock.calls.find((call) => call[0] === 'resume-library:save-entry')
    expect(saveCall?.[1].content.name).toBe('张三改')
    expect(saveCall?.[1].alias).toBe('默认简历')
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-editor:confirm-close')).toBe(false)
    expect(vm.unsavedDialogVisible).toBe(false)
    expect(ElMessage.success).toHaveBeenCalled()
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('保存当前条目时其他草稿保持未保存，不进入关闭流程', async () => {
    library = [entry(), entry({ id: 'b', alias: '第二份', name: '第二份' })]
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockResolvedValue('confirm')
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    // A 有草稿但不保存
    vm.entries[0].content.name = '张改'
    vm.selectEntry('b')
    vm.formContent.name = '李四改'
    await vm.saveCurrent()
    await flushPromises()
    expect(vm.unsavedDialogVisible).toBe(false)
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-editor:confirm-close')).toBe(false)
    expect(vm.isDirty(vm.entries[0])).toBe(true)
  })

  it('关闭有草稿时弹未保存确认；无草稿时直接请求关闭', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.handleRequestClose()
    expect(invoke).toHaveBeenCalledWith('resume-editor:confirm-close')

    invoke.mockClear()
    vm.formContent.name = '张三改'
    await vm.handleRequestClose()
    expect(vm.unsavedDialogVisible).toBe(true)
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-editor:confirm-close')).toBe(false)
  })

  it('保存所有内容：校验通过后一次写入并关窗', async () => {
    library = []
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEntry()
    vm.formContent.name = '张三'
    vm.formContent.geekWorkExpList[0].company = 'A公司'
    vm.formContent.geekProjExpList[0].name = 'P项目'
    vm.addEntry()
    vm.formContent.name = '李四'
    vm.formContent.geekWorkExpList[0].company = 'B公司'
    vm.formContent.geekProjExpList[0].name = 'Q项目'
    await vm.saveAllAndClose()
    await flushPromises()
    const saveAllCall = invoke.mock.calls.find((call) => call[0] === 'resume-library:save-all')
    expect(saveAllCall?.[1]).toHaveLength(2)
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-editor:confirm-close')).toBe(true)
  })

  it('保存所有内容时遇到缺失公司名称：不写盘、不关窗、定位到该条目', async () => {
    library = [entry({ content: fullResume({ geekWorkExpList: [] }) })]
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEntry()
    vm.formContent.geekWorkExpList[0].company = ''
    vm.formContent.geekProjExpList[0].name = 'Q项目'
    await vm.saveAllAndClose()
    await flushPromises()
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-library:save-all')).toBe(false)
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-editor:confirm-close')).toBe(false)
    expect(vm.selectedId).toBe(vm.entries[1].id)
  })

  it('删除简历：确认后从列表移除并调用 delete', async () => {
    library = [entry(), entry({ id: 'b', alias: '第二份', name: '第二份' })]
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockResolvedValue('confirm')
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.deleteEntry(vm.entries[0])
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('resume-library:delete', 'a')
    expect(vm.entries).toHaveLength(1)
    expect(vm.selectedId).toBe('b')
  })

  it('删除最后一份简历后不自动创建新草稿，展示空态', async () => {
    library = [entry()]
    ;(ElMessageBox.confirm as ReturnType<typeof vi.fn>).mockResolvedValue('confirm')
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.deleteEntry(vm.entries[0])
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('resume-library:delete', 'a')
    expect(vm.entries).toHaveLength(0)
    expect(vm.selectedId).toBe('')
    expect(wrapper.find('.resume-empty').exists()).toBe(true)
  })

  it('已保存简历的别名立即写盘，不产生未保存状态', async () => {
    ;(ElMessageBox.prompt as ReturnType<typeof vi.fn>).mockResolvedValue({ value: '新别名' })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.renameEntry(vm.entries[0])
    await flushPromises()
    expect(vm.entries[0].alias).toBe('新别名')
    expect(invoke).toHaveBeenCalledWith('resume-library:rename', { id: 'a', alias: '新别名' })
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('新草稿的别名本地立即生效，不调用 rename IPC', async () => {
    library = []
    ;(ElMessageBox.prompt as ReturnType<typeof vi.fn>).mockResolvedValue({ value: '草稿名' })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEntry()
    invoke.mockClear()
    await vm.renameEntry(vm.entries[0])
    expect(vm.entries[0].alias).toBe('草稿名')
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-library:rename')).toBe(false)
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('已保存简历切换启用开关立即写盘且不产生未保存状态', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    await vm.toggleEntryEnabled(vm.entries[0], false)
    await flushPromises()
    expect(invoke).toHaveBeenCalledWith('resume-library:set-enabled', {
      id: 'a',
      enabled: false
    })
    expect(vm.entries[0].enabled).toBe(false)
    expect(vm.isDirty(vm.entries[0])).toBe(false)
  })

  it('新草稿切换启用开关只在本地生效，不调用 IPC', async () => {
    library = []
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEntry()
    invoke.mockClear()
    await vm.toggleEntryEnabled(vm.entries[0], false)
    expect(vm.entries[0].enabled).toBe(false)
    expect(invoke.mock.calls.some((call) => call[0] === 'resume-library:set-enabled')).toBe(false)
  })

  it('导入文件成功后生成新的未保存草稿并选中', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'resume-library:list') return Promise.resolve(JSON.parse(JSON.stringify(library)))
      if (channel === 'resume-library:parse-files') {
        return Promise.resolve({
          content: fullResume({ name: '导入的人' }),
          warnings: [],
          fileNames: ['我的简历.md'],
          model: 'm'
        })
      }
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.importFiles = [
      { name: '我的简历.md', size: 3, arrayBuffer: async () => new ArrayBuffer(1) }
    ]
    await vm.startImport()
    await flushPromises()
    expect(vm.entries).toHaveLength(2)
    expect(vm.entries[1].alias).toBe('我的简历')
    expect(vm.entries[1].source).toBe('import')
    expect(vm.formContent.name).toBe('导入的人')
    expect(vm.isDirty(vm.entries[1])).toBe(true)
    expect(vm.importDialogVisible).toBe(false)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'resume_import_started',
      expect.objectContaining({ scene: 'resume-editor', file_count: 1 })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'resume_imported',
      expect.objectContaining({ scene: 'resume-editor' })
    )
  })

  it('一次只能选择一个文件：多个文件只保留第一个并提示', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    ;(ElMessage.warning as ReturnType<typeof vi.fn>).mockClear()
    vm.addImportFiles([
      { name: 'a.md', size: 3 },
      { name: 'b.md', size: 4 }
    ])
    expect(vm.importFiles).toHaveLength(1)
    expect(vm.importFiles[0].name).toBe('a.md')
    expect(ElMessage.warning).toHaveBeenCalled()
  })

  it('导入失败时保留已选文件并展示可读错误', async () => {
    invoke.mockImplementation((channel: string) => {
      if (channel === 'resume-library:list') return Promise.resolve(JSON.parse(JSON.stringify(library)))
      if (channel === 'resume-library:parse-files') {
        return Promise.reject(new Error('LLM_CONFIG_MISSING'))
      }
      return Promise.resolve(null)
    })
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.importFiles = [
      { name: '我的简历.md', size: 3, arrayBuffer: async () => new ArrayBuffer(1) }
    ]
    await vm.startImport()
    await flushPromises()
    expect(vm.importError).toContain('配置大语言模型')
    expect(vm.importFiles).toHaveLength(1)
    expect(vm.entries).toHaveLength(1)
    expect(gtagRenderer).toHaveBeenCalledWith(
      'resume_import_failed',
      expect.objectContaining({ scene: 'resume-editor', error_code: expect.any(String) })
    )
  })

  it('教育经历可增/移/删', async () => {
    const wrapper = mountEditor()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.addEducation()
    vm.addEducation()
    expect(vm.formContent.educationList).toHaveLength(2)
    vm.formContent.educationList[0].school = 'A大学'
    vm.formContent.educationList[1].school = 'B大学'
    vm.moveEducationDown(0)
    expect(vm.formContent.educationList.map((item: any) => item.school)).toEqual(['B大学', 'A大学'])
    vm.moveEducationUp(1)
    expect(vm.formContent.educationList.map((item: any) => item.school)).toEqual(['A大学', 'B大学'])
    vm.removeEducation(1)
    expect(vm.formContent.educationList).toHaveLength(1)
  })
})
