import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessage } from 'element-plus'
import FilterMatchTestDialog from './FilterMatchTestDialog.vue'
import { PRESET_TEST_JOBS } from './preset-jobs'
import { getDaemonClient } from '../daemon-client'

vi.mock('../daemon-client', () => ({
  getDaemonClient: vi.fn().mockRejectedValue(new Error('daemon unavailable'))
}))

const evaluate = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  evaluate.mockResolvedValue([])
  vi.stubGlobal('api', {
    filterAuthoring: {
      evaluate,
      evaluateAi: vi.fn(),
      buildPrompt: vi.fn(),
      generateRules: vi.fn()
    }
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke: vi.fn() } })
})

function mountDialog() {
  return mount(FilterMatchTestDialog, {
    props: {
      modelValue: true,
      form: { jobFilterLlmPrompt: '只看北京' }
    },
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElTable: { template: '<div><slot /></div>' },
        ElTableColumn: { template: '<div><slot /></div>' },
        ElDialog: {
          props: ['modelValue'],
          template: '<div v-if="modelValue" class="dialog-stub"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

describe('FilterMatchTestDialog', () => {
  it('展示预置职位，未选择时提示而不是发起测试', async () => {
    const warning = vi.spyOn(ElMessage, 'warning').mockReturnValue({} as never)
    const wrapper = mountDialog()
    await flushPromises()
    const button = wrapper.findAll('button').find((it) => it.text() === '正则测试')!
    await button.trigger('click')
    await flushPromises()
    expect(warning).toHaveBeenCalled()
    expect(evaluate).not.toHaveBeenCalled()
  })

  it('预置职位正则测试只本地调用 evaluate，不读守护进程', async () => {
    const wrapper = mountDialog()
    await flushPromises()
    const vm = wrapper.vm as any
    vm.selectedJobs = [PRESET_TEST_JOBS[0]]
    vm.runRegexTest()
    await flushPromises()
    expect(evaluate).toHaveBeenCalledWith(
      expect.objectContaining({
        jobs: [PRESET_TEST_JOBS[0]],
        skipMissingFields: false
      })
    )
    expect(getDaemonClient).not.toHaveBeenCalled()
  })

  it('AI 测试在确认前不调用模型', async () => {
    const warning = vi.spyOn(ElMessage, 'warning').mockReturnValue({} as never)
    const wrapper = mountDialog()
    await flushPromises()
    const button = wrapper.findAll('button').find((it) => it.text().includes('AI 测试'))!
    await button.trigger('click')
    await flushPromises()
    expect(warning).toHaveBeenCalled()
    expect(evaluate).not.toHaveBeenCalled()
  })
})
