import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import FilterExplanationDialog from './FilterExplanationDialog.vue'

const explainFilters = vi.fn()
const invoke = vi.fn()
const onExplainFiltersChunk = vi.fn()
const unsubscribeChunks = vi.fn()
let chunkListener: ((chunk: any) => void) | null = null

beforeEach(() => {
  vi.clearAllMocks()
  chunkListener = null
  explainFilters.mockResolvedValue({
    explanation: '【当前条件总览】\n北京的前端岗位。',
    reasoning: '先看城市，再看薪资是否重叠。'
  })
  invoke.mockResolvedValue(undefined)
  onExplainFiltersChunk.mockImplementation((listener: (chunk: any) => void) => {
    chunkListener = listener
    return unsubscribeChunks
  })
  vi.stubGlobal('api', {
    filterAuthoring: { explainFilters, onExplainFiltersChunk }
  })
  vi.stubGlobal('electron', { ipcRenderer: { invoke } })
})

function mountDialog(form: Record<string, unknown> = {}) {
  return mount(FilterExplanationDialog, {
    props: { modelValue: true, form },
    global: {
      plugins: [ElementPlus],
      stubs: {
        ElDialog: {
          props: ['modelValue'],
          template: '<div v-if="modelValue"><slot /><slot name="footer" /></div>'
        }
      }
    }
  })
}

describe('FilterExplanationDialog', () => {
  it('打开时发送筛选字段白名单，并展示纯文本解读', async () => {
    const wrapper = mountDialog({
      expectCompanies: '公司A,公司B',
      expectCityList: ['北京'],
      expectSalaryLow: 20,
      jobFilterMatchType: 'ai',
      jobFilterLlmPrompt: '不发送的 Prompt',
      dingtalkRobotAccessToken: 'secret-token'
    })
    await flushPromises()

    expect(explainFilters).toHaveBeenCalledWith({
      config: expect.objectContaining({
        expectCompanies: ['公司A', '公司B'],
        expectCityList: ['北京'],
        expectSalaryLow: 20
      }),
      requestId: expect.any(String)
    })
    const sentConfig = explainFilters.mock.calls[0][0].config
    expect(sentConfig).not.toHaveProperty('dingtalkRobotAccessToken')
    expect(sentConfig).not.toHaveProperty('jobFilterMatchType')
    expect(sentConfig).not.toHaveProperty('jobFilterLlmPrompt')
    expect(wrapper.text()).toContain('当前条件总览')
    expect(wrapper.find('pre').text()).toContain('北京的前端岗位')
    const reasoning = wrapper.find('.filter-explanation__reasoning')
    expect(reasoning.element.tagName).toBe('DETAILS')
    expect(reasoning.find('summary').text()).toBe('深度思考')
    expect(reasoning.text()).toContain('先看城市，再看薪资是否重叠。')
  })

  it('没有深度思考内容或只有空白时不显示引用块', async () => {
    explainFilters.mockResolvedValueOnce({ explanation: '普通解读', reasoning: '' })
    const wrapper = mountDialog({})
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning').exists()).toBe(false)

    explainFilters.mockResolvedValueOnce({ explanation: '只有空白', reasoning: '  \n  ' })
    wrapper.vm.requestExplanation()
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning').exists()).toBe(false)
  })

  it('未配置模型时拉起配置并自动重试', async () => {
    explainFilters
      .mockRejectedValueOnce(new Error('LLM_CONFIG_MISSING'))
      .mockResolvedValueOnce({ explanation: '重试后的解读' })
    const wrapper = mountDialog({ expectCityList: ['北京'] })
    await flushPromises()

    expect(invoke).toHaveBeenCalledWith('llm-config')
    expect(explainFilters).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('重试后的解读')
  })

  it('请求失败展示错误，可点击重试', async () => {
    explainFilters
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({ explanation: '重试成功' })
    const wrapper = mountDialog({})
    await flushPromises()

    expect(wrapper.text()).toContain('network down')
    const retry = wrapper.findAll('button').find((it) => it.text() === '重试')
    expect(retry).toBeTruthy()
    await retry!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('重试成功')
  })

  it('流式追加 reasoning/content，最终以返回值收尾', async () => {
    let resolveFinal: ((value: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFinal = resolve
        })
    )
    const wrapper = mountDialog({ expectCityList: ['北京'] })
    await flushPromises()

    const requestId = explainFilters.mock.calls[0][0].requestId
    expect(requestId).toBeTruthy()
    chunkListener!({ requestId, type: 'reasoning', delta: '先想一步。' })
    chunkListener!({ requestId, type: 'content', delta: '部分解读。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning').text()).toContain('先想一步。')
    expect(wrapper.find('pre').text()).toContain('部分解读。')

    // 不属于本次请求的 chunk 不能串台
    chunkListener!({ requestId: 'other', type: 'content', delta: '别的请求' })
    await flushPromises()
    expect(wrapper.find('pre').text()).not.toContain('别的请求')

    resolveFinal!({ explanation: '完整解读。', reasoning: '先想一步。' })
    await flushPromises()
    expect(wrapper.find('pre').text()).toBe('完整解读。')

    wrapper.unmount()
    expect(unsubscribeChunks).toHaveBeenCalled()
  })

  it.each([
    ['EMPTY_EXPLANATION_LENGTH', '输出被截断'],
    ['EMPTY_EXPLANATION_REASONING_ONLY', '只返回了思考内容'],
    ['EMPTY_EXPLANATION', '返回了空内容']
  ])('空最终回答错误映射：%s', async (code, text) => {
    explainFilters.mockRejectedValueOnce(new Error(code))
    const wrapper = mountDialog({})
    await flushPromises()
    expect(wrapper.text()).toContain(text)
    expect(wrapper.text()).not.toContain(code)
    expect(wrapper.findAll('button').some((it) => it.text() === '重试')).toBe(true)
  })

  it('关闭状态不发起请求', async () => {
    mount(FilterExplanationDialog, {
      props: { modelValue: false, form: {} },
      global: { plugins: [ElementPlus] }
    })
    await flushPromises()
    expect(explainFilters).not.toHaveBeenCalled()
  })
})
