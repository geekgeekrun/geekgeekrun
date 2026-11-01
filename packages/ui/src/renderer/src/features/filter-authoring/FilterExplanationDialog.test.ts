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
    expect(reasoning.find('.filter-explanation__reasoning-body').text()).toBe(
      '先看城市，再看薪资是否重叠。'
    )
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

  it('光标只出现在正在输出的区域，结束后隐藏并忽略迟到增量', async () => {
    let resolveFinal: ((value: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFinal = resolve
        })
    )
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    chunkListener!({ requestId, type: 'reasoning', delta: '思考中。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning .filter-explanation__caret').exists()).toBe(
      true
    )
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    chunkListener!({ requestId, type: 'content', delta: '正文。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning .filter-explanation__caret').exists()).toBe(
      false
    )
    expect(wrapper.find('.filter-explanation__text .filter-explanation__caret').exists()).toBe(true)

    resolveFinal!({ explanation: '正文完成。', reasoning: '思考中。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    chunkListener!({ requestId, type: 'content', delta: '迟到内容。' })
    await flushPromises()
    expect(wrapper.find('pre').text()).toBe('正文完成。')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
  })

  it('正文自动跟随底部，上滚暂停、回到底部附近恢复', async () => {
    let resolveFinal: ((value: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFinal = resolve
        })
    )
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId

    chunkListener!({ requestId, type: 'content', delta: '第一段。' })
    await flushPromises()
    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })

    chunkListener!({ requestId, type: 'content', delta: '第二段。' })
    await flushPromises()
    expect(pre.scrollTop).toBe(1000)

    // 用户上滚离开底部超过 40px
    pre.scrollTop = 100
    pre.dispatchEvent(new Event('scroll'))
    chunkListener!({ requestId, type: 'content', delta: '第三段。' })
    await flushPromises()
    expect(pre.scrollTop).toBe(100)

    // 回到距底部 20px 以内，恢复跟随
    pre.scrollTop = 780
    pre.dispatchEvent(new Event('scroll'))
    chunkListener!({ requestId, type: 'content', delta: '第四段。' })
    await flushPromises()
    expect(pre.scrollTop).toBe(1000)

    resolveFinal!({ explanation: '完成。', reasoning: '' })
    await flushPromises()
  })

  it('深度思考区域独立跟随，正文滚动状态互不影响', async () => {
    let resolveFinal: ((value: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFinal = resolve
        })
    )
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId

    chunkListener!({ requestId, type: 'reasoning', delta: '先想一步。' })
    await flushPromises()
    const body = wrapper.find('.filter-explanation__reasoning-body').element as HTMLElement
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 800 })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 200 })

    chunkListener!({ requestId, type: 'reasoning', delta: '再想一步。' })
    await flushPromises()
    expect(body.scrollTop).toBe(800)

    // 用户上滚思考区后暂停跟随
    body.scrollTop = 100
    body.dispatchEvent(new Event('scroll'))
    chunkListener!({ requestId, type: 'reasoning', delta: '继续思考。' })
    await flushPromises()
    expect(body.scrollTop).toBe(100)

    // 正文区域仍从跟随状态开始，且不影响思考区位置
    chunkListener!({ requestId, type: 'content', delta: '正文。' })
    await flushPromises()
    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })
    chunkListener!({ requestId, type: 'content', delta: '更多正文。' })
    await flushPromises()
    expect(pre.scrollTop).toBe(1000)
    expect(body.scrollTop).toBe(100)

    resolveFinal!({ explanation: '完成。', reasoning: '完成思考。' })
    await flushPromises()
  })

  it('流式失败隐藏光标，重试后重新从跟随状态开始', async () => {
    let rejectFinal: ((reason: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectFinal = reject
        })
    )
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '部分内容。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(true)

    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })
    pre.scrollTop = 100
    pre.dispatchEvent(new Event('scroll'))

    rejectFinal!(new Error('network down'))
    await flushPromises()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
    expect(wrapper.text()).toContain('network down')

    let resolveSecond: ((value: unknown) => void) | null = null
    explainFilters.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSecond = resolve
        })
    )
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '重试')!
      .trigger('click')
    await flushPromises()

    const secondRequestId = explainFilters.mock.calls[1][0].requestId
    chunkListener!({ requestId: secondRequestId, type: 'content', delta: '重试内容。' })
    await flushPromises()
    const retryPre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(retryPre, 'scrollHeight', { configurable: true, value: 500 })
    Object.defineProperty(retryPre, 'clientHeight', { configurable: true, value: 100 })
    chunkListener!({ requestId: secondRequestId, type: 'content', delta: '更多内容。' })
    await flushPromises()
    expect(retryPre.scrollTop).toBe(500)

    resolveSecond!({ explanation: '完成。', reasoning: '' })
    await flushPromises()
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
