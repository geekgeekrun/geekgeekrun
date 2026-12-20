import { describe, it, expect, vi, beforeEach } from 'vitest'

// 以 vi.hoisted 提供可在 mock 工厂与用例中共享的替身，避免真实出网。
const { createMock, OpenAICtor } = vi.hoisted(() => {
  const createMock = vi.fn()
  const OpenAICtor = vi.fn(function (opts) {
    this.__opts = opts
    this.chat = { completions: { create: createMock } }
  })
  return { createMock, OpenAICtor }
})

vi.mock('openai', () => ({ default: OpenAICtor }))

const { completes, completesStream, extractReasoningContent } = await import('./gpt-request.mjs')

const makeCompletion = (content = 'hello') => ({
  choices: [{ message: { content } }]
})

beforeEach(() => {
  createMock.mockReset()
  OpenAICtor.mockClear()
  // 抑制源码中的 console.log 输出
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('completes', () => {
  it('用 baseURL/apiKey 构造 OpenAI 客户端', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      { baseURL: 'https://api.example.com', apiKey: 'sk-test', model: 'gpt-x' },
      [{ role: 'user', content: 'hi' }]
    )

    expect(OpenAICtor).toHaveBeenCalledTimes(1)
    expect(OpenAICtor).toHaveBeenCalledWith({
      baseURL: 'https://api.example.com',
      apiKey: 'sk-test'
    })
    // 注意：model 不应传入构造函数
    expect(OpenAICtor.mock.calls[0][0]).not.toHaveProperty('model')
  })

  it('兼容 llm.json 的 providerCompleteApiUrl/providerApiSecret 字段', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      {
        providerCompleteApiUrl: 'https://llm.example.com/v1',
        providerApiSecret: 'sk-provider',
        model: 'provider-model'
      },
      []
    )
    expect(OpenAICtor).toHaveBeenCalledWith({
      baseURL: 'https://llm.example.com/v1',
      apiKey: 'sk-provider'
    })
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'provider-model' })
    )
  })

  it('以固定的采样参数发起 chat.completions.create', async () => {
    createMock.mockResolvedValue(makeCompletion())
    const messages = [{ role: 'user', content: 'ping' }]
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'my-model' },
      messages
    )

    expect(createMock).toHaveBeenCalledTimes(1)
    expect(createMock).toHaveBeenCalledWith({
      messages,
      model: 'my-model',
      frequency_penalty: 0,
      max_tokens: 100,
      temperature: 0.1
    })
  })

  it('原样返回底层 completion 对象', async () => {
    const completion = makeCompletion('返回内容')
    createMock.mockResolvedValue(completion)
    const result = await completes(
      { baseURL: 'b', apiKey: 'k', model: 'm' },
      []
    )
    expect(result).toBe(completion)
  })

  it('打印首个 choice 的消息内容', async () => {
    createMock.mockResolvedValue(makeCompletion('打印我'))
    await completes({ baseURL: 'b', apiKey: 'k', model: 'm' }, [])
    expect(console.log).toHaveBeenCalledWith('打印我')
  })

  it('传入 AbortSignal 时透传给 OpenAI SDK', async () => {
    createMock.mockResolvedValue(makeCompletion())
    const controller = new AbortController()
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'm' },
      [],
      { signal: controller.signal }
    )
    expect(createMock).toHaveBeenCalledWith(expect.any(Object), {
      signal: controller.signal
    })
  })

  it('底层调用抛错时向上传播', async () => {
    createMock.mockRejectedValue(new Error('boom'))
    await expect(
      completes({ baseURL: 'b', apiKey: 'k', model: 'm' }, [])
    ).rejects.toThrow('boom')
  })

  it('可选参数允许职位筛选使用更长的输出与不同温度', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'm' },
      [],
      { maxTokens: 4096, temperature: 0.2 }
    )
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ max_tokens: 4096, temperature: 0.2 })
    )
  })

  it('OpenAI o 系列：改用 max_completion_tokens，省略不支持的采样参数', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes({ baseURL: 'b', apiKey: 'k', model: 'o3-mini' }, [])

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'o3-mini',
      max_completion_tokens: 4096
    })
  })

  it('OpenAI 推理模型保留调用方更大的输出预算', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'openai/gpt-5' },
      [],
      { maxTokens: 6000 }
    )
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({ max_completion_tokens: 6000 })
    )
  })

  it('DeepSeek 推理模型默认预算至少 512，避免 JSON 被截断', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes({ baseURL: 'b', apiKey: 'k', model: 'deepseek-r1:14b' }, [])

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'deepseek-r1:14b',
      max_tokens: 512
    })
  })

  it('DeepSeek-R1 等：继续用 max_tokens，省略 temperature/frequency_penalty', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'deepseek-reasoner' },
      [],
      { maxTokens: 2048 }
    )

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'deepseek-reasoner',
      max_tokens: 2048
    })
  })

  it('配置 reasoningEffort：发送 reasoning_effort 并按 OpenAI 推理规则', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      { baseURL: 'b', apiKey: 'k', model: 'custom-reasoner', reasoningEffort: 'high' },
      [],
      { maxTokens: 2048 }
    )

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'custom-reasoner',
      max_completion_tokens: 4096,
      reasoning_effort: 'high'
    })
  })

  it('流式请求复用参数适配并逐块回调 reasoning/content', async () => {
    createMock.mockResolvedValue(
      (async function* () {
        yield { choices: [{ delta: { reasoning_content: '先想' } }] }
        yield { choices: [{ delta: { content: '答' } }] }
        yield { choices: [{ delta: { content: '案' }, finish_reason: 'stop' }] }
      })()
    )
    const deltas = []
    const result = await completesStream(
      { baseURL: 'b', apiKey: 'k', model: 'deepseek-reasoner' },
      [],
      {},
      (delta) => deltas.push(delta)
    )

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'deepseek-reasoner',
      max_tokens: 512,
      stream: true
    })
    expect(result).toEqual({
      content: '答案',
      reasoning: '先想',
      finishReason: 'stop'
    })
    expect(deltas).toEqual([
      { type: 'reasoning', delta: '先想' },
      { type: 'content', delta: '答' },
      { type: 'content', delta: '案' }
    ])
  })

  it('流式 OpenAI 推理模型使用 max_completion_tokens', async () => {
    createMock.mockResolvedValue(
      (async function* () {
        yield { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }
      })()
    )
    await completesStream({ baseURL: 'b', apiKey: 'k', model: 'o3-mini' }, [])
    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'o3-mini',
      max_completion_tokens: 4096,
      stream: true
    })
  })

  it('提取 reasoning_content / reasoning / reasoning_details，缺失时返回空串', () => {
    expect(
      extractReasoningContent({ choices: [{ message: { reasoning_content: '  先想一步  ' } }] })
    ).toBe('先想一步')
    expect(extractReasoningContent({ choices: [{ message: { reasoning: '思考过程' } }] })).toBe(
      '思考过程'
    )
    expect(
      extractReasoningContent({
        choices: [{ message: { reasoning_details: [{ text: '第一步' }, { text: '第二步' }] } }]
      })
    ).toBe('第一步\n第二步')
    expect(extractReasoningContent({ choices: [{ message: { content: '答案' } }] })).toBe('')
    expect(extractReasoningContent(null)).toBe('')
  })

  it('_extra 合并进请求体，并可覆盖标准参数', async () => {
    createMock.mockResolvedValue(makeCompletion())
    await completes(
      {
        baseURL: 'b',
        apiKey: 'k',
        model: 'qwen3-32b',
        _extra: { enable_thinking: true, temperature: 0.7 }
      },
      []
    )

    expect(createMock).toHaveBeenCalledWith({
      messages: [],
      model: 'qwen3-32b',
      frequency_penalty: 0,
      max_tokens: 100,
      temperature: 0.7,
      enable_thinking: true
    })
  })
})
