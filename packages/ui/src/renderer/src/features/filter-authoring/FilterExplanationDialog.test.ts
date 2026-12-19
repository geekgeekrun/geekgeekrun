import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import FilterExplanationDialog from './FilterExplanationDialog.vue'
import { gtagRenderer } from '@renderer/utils/gtag'

vi.mock('@renderer/utils/gtag', () => ({ gtagRenderer: vi.fn() }))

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

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function mountDialog(form: Record<string, unknown> = {}, extraProps: Record<string, unknown> = {}) {
  return mount(FilterExplanationDialog, {
    props: { modelValue: true, form, ...extraProps },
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

function pendingRequest() {
  let resolve: ((value: unknown) => void) | null = null
  let reject: ((reason: unknown) => void) | null = null
  explainFilters.mockImplementationOnce(
    () =>
      new Promise((res, rej) => {
        resolve = res
        reject = rej
      })
  )
  return {
    resolve: (value: unknown) => resolve!(value),
    reject: (reason: unknown) => reject!(reason)
  }
}

function useTypingTimers(randomValue = 0) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  return vi.spyOn(Math, 'random').mockReturnValue(randomValue)
}

function useAllTypingTimers(randomValue = 0) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] })
  return vi.spyOn(Math, 'random').mockReturnValue(randomValue)
}

async function advanceTyping(ms = 100) {
  await vi.advanceTimersByTimeAsync(ms)
  await flushPromises()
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
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_explanation_requested',
      expect.objectContaining({ scene: 'filter-authoring', surface: 'config' })
    )
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_explanation_success',
      expect.objectContaining({
        scene: 'filter-authoring',
        surface: 'config',
        duration_ms: expect.any(Number),
        has_reasoning: true
      })
    )
  })

  it('scopeSelectionHidden 时把界面约束一并传给主进程', async () => {
    mountDialog({ expectCityList: ['北京'] }, { scopeSelectionHidden: true })
    await flushPromises()
    expect(explainFilters).toHaveBeenCalledWith(
      expect.objectContaining({
        scopeSelectionHidden: true,
        config: expect.objectContaining({ expectCityList: ['北京'] })
      })
    )
  })

  it('OOBE 复核入口使用 surface=oobe_review，失败只上报归类错误码', async () => {
    explainFilters.mockRejectedValueOnce(new Error('EMPTY_EXPLANATION_REASONING_ONLY'))
    mountDialog({}, { surface: 'oobe_review' })
    await flushPromises()
    expect(gtagRenderer).toHaveBeenCalledWith(
      'filter_explanation_requested',
      expect.objectContaining({ surface: 'oobe_review' })
    )
    const errorCall = vi
      .mocked(gtagRenderer)
      .mock.calls.find(([name]) => name === 'filter_explanation_error')
    expect(errorCall).toBeTruthy()
    expect(errorCall![1]).toEqual(
      expect.objectContaining({ surface: 'oobe_review', error_code: 'reasoning_only' })
    )
    expect(errorCall![1]).not.toHaveProperty('message')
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

  it('流式增量按打字队列上屏，最终以返回值收尾', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({ expectCityList: ['北京'] })
    await flushPromises()

    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'reasoning', delta: '先想一步。' })
    chunkListener!({ requestId, type: 'content', delta: '部分解读。' })
    await flushPromises()
    // 增量只入队，尚未上屏
    expect(wrapper.find('.filter-explanation__reasoning-body').exists()).toBe(true)
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toBe('')
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    // 先打完深度思考，再打正文
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toBe('先想一步。')
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('部分解读。')

    // 不属于本次请求的 chunk 不能串台
    chunkListener!({ requestId: 'other', type: 'content', delta: '别的请求' })
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('部分解读。')

    request.resolve({ explanation: '完整解读。', reasoning: '先想一步。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('完整解读。')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    wrapper.unmount()
    expect(unsubscribeChunks).toHaveBeenCalled()
  })

  it('光标只出现在正在打字的区域，队列空但请求未结束时保留', async () => {
    useTypingTimers()
    const request = pendingRequest()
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

    // 队列已清空，但请求仍在进行且思考区是活跃通道：光标继续等待
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toBe('思考中。')
    expect(wrapper.find('.filter-explanation__reasoning .filter-explanation__caret').exists()).toBe(
      true
    )

    chunkListener!({ requestId, type: 'content', delta: '正文。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning .filter-explanation__caret').exists()).toBe(
      false
    )

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('正文。')
    expect(wrapper.find('.filter-explanation__text .filter-explanation__caret').exists()).toBe(true)

    request.resolve({ explanation: '正文完成。', reasoning: '思考中。' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    chunkListener!({ requestId, type: 'content', delta: '迟到内容。' })
    await flushPromises()
    expect(wrapper.find('pre').text()).toBe('正文完成。')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
  })

  it('新上屏的文本按批次渐显', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: 'a'.repeat(120) })
    await flushPromises()

    await advanceTyping()
    expect(wrapper.findAll('.filter-explanation__text .filter-explanation__fade-in')).toHaveLength(
      1
    )
    await advanceTyping()
    expect(wrapper.findAll('.filter-explanation__text .filter-explanation__fade-in')).toHaveLength(
      2
    )
    await advanceTyping()
    expect(wrapper.findAll('.filter-explanation__text .filter-explanation__fade-in')).toHaveLength(
      3
    )

    request.resolve({ explanation: 'a'.repeat(120), reasoning: '' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('a'.repeat(120))
  })

  it('深度思考打完后自动折叠；用户滚动过则不折叠', async () => {
    useAllTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    const details = () => wrapper.find('details').element as HTMLDetailsElement

    chunkListener!({ requestId, type: 'reasoning', delta: '思考中。' })
    await flushPromises()
    expect(details().open).toBe(true)
    await vi.advanceTimersByTimeAsync(100)
    await flushPromises()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toBe('思考中。')

    // 仍在深度思考流里，不折叠
    await vi.advanceTimersByTimeAsync(500)
    await flushPromises()
    expect(details().open).toBe(true)

    // 正文开始后，深度思考打字结束，等待 0.4s 自动折叠
    chunkListener!({ requestId, type: 'content', delta: '正文。' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    expect(details().open).toBe(false)

    request.resolve({ explanation: '正文。', reasoning: '思考中。' })
  })

  it('用户主动滚动或折叠过深度思考后，不再自动折叠', async () => {
    useAllTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    const details = () => wrapper.find('details').element as HTMLDetailsElement

    chunkListener!({ requestId, type: 'reasoning', delta: '思考中。' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(100)
    await wrapper.find('.filter-explanation__reasoning-body').trigger('wheel')
    await wrapper.find('summary').trigger('click')
    await wrapper.find('summary').trigger('click')

    chunkListener!({ requestId, type: 'content', delta: '正文。' })
    await flushPromises()
    await vi.advanceTimersByTimeAsync(400)
    await flushPromises()
    expect(details().open).toBe(true)

    request.resolve({ explanation: '正文。', reasoning: '思考中。' })
  })

  it('每 0.1 秒从队列取 50-150 字上屏', async () => {
    const random = useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: 'a'.repeat(400) })
    await flushPromises()

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toHaveLength(50)

    random.mockReturnValue(0.999)
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toHaveLength(200)

    random.mockReturnValue(0)
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toHaveLength(250)

    request.resolve({ explanation: '完成。', reasoning: '' })
    await flushPromises()
  })

  it('打字进行中不显示空态文案，队列清空后才显示', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    const reasoningText = 'a'.repeat(100)
    chunkListener!({ requestId, type: 'reasoning', delta: reasoningText })
    await flushPromises()

    request.resolve({ explanation: '', reasoning: reasoningText })
    await flushPromises()
    // 请求已结束但思考队列还在打字：不能提前显示空态
    expect(wrapper.text()).not.toContain('没有可展示的解读结果')

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toHaveLength(50)
    expect(wrapper.text()).not.toContain('没有可展示的解读结果')

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toHaveLength(100)
    expect(wrapper.text()).toContain('没有可展示的解读结果')
  })

  it('深度思考未打完时正文不上屏', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    const reasoningText = 'a'.repeat(100)
    const contentText = 'b'.repeat(100)
    chunkListener!({ requestId, type: 'reasoning', delta: reasoningText })
    chunkListener!({ requestId, type: 'content', delta: contentText })
    await flushPromises()

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toHaveLength(50)
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__reasoning-body').text()).toHaveLength(100)
    // 思考队列已清空，但本周期只打了思考，正文要到下一个周期
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toHaveLength(50)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toHaveLength(100)

    request.resolve({ explanation: '完成。', reasoning: reasoningText })
    await flushPromises()
  })

  it('没有深度思考时直接打正文', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: 'abcdefghij'.repeat(6) })
    await flushPromises()

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('abcdefghij'.repeat(5))

    request.resolve({ explanation: '完成。', reasoning: '' })
    await flushPromises()
  })

  it('队列空但请求未结束时继续等待后续文本', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '0123456789' })
    await flushPromises()

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('0123456789')
    // 队列已空、请求未结束：定时器不能停
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('0123456789')

    chunkListener!({ requestId, type: 'content', delta: 'abcdefghij' })
    await flushPromises()
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('0123456789abcdefghij')

    request.resolve({ explanation: '完成。', reasoning: '' })
    await flushPromises()
  })

  it('请求结束后继续上屏直到队列清空，光标随之隐藏', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    const fullText = '0123456789'.repeat(6)
    chunkListener!({ requestId, type: 'content', delta: fullText })
    await flushPromises()

    request.resolve({ explanation: fullText, reasoning: '' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe(fullText.slice(0, 50))
    expect(wrapper.find('.filter-explanation__text .filter-explanation__caret').exists()).toBe(true)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe(fullText)
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    // 队列清空且请求已结束：定时器停止，不再变化
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe(fullText)
  })

  it('最终文本扩展已展示前缀时只补剩余部分', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '前半段' })
    await flushPromises()
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('前半段')

    request.resolve({ explanation: '前半段后半段内容', reasoning: '' })
    await flushPromises()
    // 已展示前缀不重复，剩余部分继续按节奏上屏
    expect(wrapper.find('.filter-explanation__text').text()).toBe('前半段')
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('前半段后半段内容')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
  })

  it('最终文本不以已展示内容开头时整段替换', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '旧内容' })
    await flushPromises()
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('旧内容')

    request.resolve({ explanation: '完全不同的解读', reasoning: '' })
    await flushPromises()
    expect(wrapper.find('.filter-explanation__text').text()).toBe('完全不同的解读')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
  })

  it('请求失败清空队列，不在错误提示之外继续上屏', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: 'a'.repeat(25) })
    await flushPromises()

    request.reject(new Error('network down'))
    await flushPromises()
    expect(wrapper.text()).toContain('network down')
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)

    await advanceTyping()
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)

    const retryRequest = pendingRequest()
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '重试')!
      .trigger('click')
    await flushPromises()
    await advanceTyping()
    // 旧队列已被清空，重试没有新增量时不显示任何内容
    expect(wrapper.find('.filter-explanation__text').exists()).toBe(false)
    retryRequest.resolve({ explanation: '完成', reasoning: '' })
    await flushPromises()
  })

  it('正文自动跟随底部，上滚暂停、回到底部附近恢复', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '0123456789'.repeat(20) })
    await flushPromises()

    await advanceTyping()
    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })

    await advanceTyping()
    expect(pre.scrollTop).toBe(1000)

    // 用户上滚离开底部超过 40px
    pre.scrollTop = 100
    pre.dispatchEvent(new Event('scroll'))
    await advanceTyping()
    expect(pre.scrollTop).toBe(100)

    // 回到距底部 20px 以内，恢复跟随
    pre.scrollTop = 780
    pre.dispatchEvent(new Event('scroll'))
    await advanceTyping()
    expect(pre.scrollTop).toBe(1000)

    request.resolve({ explanation: '完成。', reasoning: '' })
    await flushPromises()
  })

  it('深度思考区域独立跟随，正文滚动状态互不影响', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'reasoning', delta: '0123456789'.repeat(12) })
    await flushPromises()

    await advanceTyping()
    const body = wrapper.find('.filter-explanation__reasoning-body').element as HTMLElement
    Object.defineProperty(body, 'scrollHeight', { configurable: true, value: 800 })
    Object.defineProperty(body, 'clientHeight', { configurable: true, value: 200 })

    await advanceTyping()
    expect(body.scrollTop).toBe(800)

    // 用户上滚思考区后暂停跟随
    body.scrollTop = 100
    body.dispatchEvent(new Event('scroll'))
    await advanceTyping()
    expect(body.scrollTop).toBe(100)
    await advanceTyping()
    expect(body.scrollTop).toBe(100)

    // 正文区域仍从跟随状态开始，且不影响思考区位置
    chunkListener!({ requestId, type: 'content', delta: '0123456789'.repeat(12) })
    await flushPromises()
    await advanceTyping()
    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })
    await advanceTyping()
    expect(pre.scrollTop).toBe(1000)
    expect(body.scrollTop).toBe(100)

    request.resolve({ explanation: '完成。', reasoning: '完成思考。' })
    await flushPromises()
  })

  it('流式失败隐藏光标，重试后重新从跟随状态开始', async () => {
    useTypingTimers()
    const request = pendingRequest()
    const wrapper = mountDialog({})
    await flushPromises()
    const requestId = explainFilters.mock.calls[0][0].requestId
    chunkListener!({ requestId, type: 'content', delta: '0123456789'.repeat(3) })
    await flushPromises()
    await advanceTyping()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(true)

    const pre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(pre, 'scrollHeight', { configurable: true, value: 1000 })
    Object.defineProperty(pre, 'clientHeight', { configurable: true, value: 200 })
    pre.scrollTop = 100
    pre.dispatchEvent(new Event('scroll'))

    request.reject(new Error('network down'))
    await flushPromises()
    expect(wrapper.find('.filter-explanation__caret').exists()).toBe(false)
    expect(wrapper.text()).toContain('network down')

    const retryRequest = pendingRequest()
    await wrapper
      .findAll('button')
      .find((it) => it.text() === '重试')!
      .trigger('click')
    await flushPromises()

    const secondRequestId = explainFilters.mock.calls[1][0].requestId
    chunkListener!({
      requestId: secondRequestId,
      type: 'content',
      delta: `重试内容${'0123456789'.repeat(10)}`
    })
    await flushPromises()
    await advanceTyping()
    const retryPre = wrapper.find('.filter-explanation__text').element as HTMLElement
    Object.defineProperty(retryPre, 'scrollHeight', { configurable: true, value: 500 })
    Object.defineProperty(retryPre, 'clientHeight', { configurable: true, value: 100 })
    await advanceTyping()
    expect(retryPre.scrollTop).toBe(500)

    retryRequest.resolve({ explanation: '完成。', reasoning: '' })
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
