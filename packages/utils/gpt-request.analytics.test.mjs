import { beforeEach, describe, expect, it, vi } from 'vitest'

const hoisted = vi.hoisted(() => {
  const createMock = vi.fn()
  const track = vi.fn()
  const OpenAICtor = vi.fn(function () {
    this.chat = { completions: { create: createMock } }
  })
  return { createMock, track, OpenAICtor }
})

vi.mock('openai', () => ({ default: hoisted.OpenAICtor }))
vi.mock('./analytics/default-client.mjs', () => ({
  getDefaultAnalyticsClient: () => ({ enabled: true, track: hoisted.track }),
  recordLlmRequestStat: vi.fn()
}))

const { completes, completesStream } = await import('./gpt-request.mjs')

beforeEach(() => {
  hoisted.createMock.mockReset()
  hoisted.track.mockClear()
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('LLM 请求埋点', () => {
  it('成功时上报 purpose/耗时/token，且不含密钥与消息内容', async () => {
    hoisted.createMock.mockResolvedValue({
      choices: [{ message: { content: 'SECRET_CONTENT' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    })
    await completes(
      { baseURL: 'https://api.example.com/v1', apiKey: 'sk-secret-key', model: 'm' },
      [{ role: 'user', content: 'PRIVATE_PROMPT' }],
      { purpose: 'resume_parse' }
    )
    expect(hoisted.track).toHaveBeenCalledWith(
      'llm_request_finished',
      expect.objectContaining({
        purpose: 'resume_parse',
        ok: true,
        stream: false,
        cache_hit: false,
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15,
        duration_ms: expect.any(Number)
      })
    )
    const payload = JSON.stringify(hoisted.track.mock.calls[0][1])
    expect(payload).not.toContain('secret-key')
    expect(payload).not.toContain('PRIVATE_PROMPT')
    expect(payload).not.toContain('SECRET_CONTENT')
  })

  it('失败时上报归类 error_code 并继续抛错', async () => {
    hoisted.createMock.mockRejectedValue(new Error('fetch failed'))
    await expect(
      completes({ baseURL: 'b', apiKey: 'k', model: 'm' }, [], { purpose: 'filter_list' })
    ).rejects.toThrow('fetch failed')
    expect(hoisted.track).toHaveBeenCalledWith(
      'llm_request_finished',
      expect.objectContaining({
        purpose: 'filter_list',
        ok: false,
        error_code: 'network'
      })
    )
  })

  it('流式请求同样上报且标记 stream=true', async () => {
    hoisted.createMock.mockResolvedValue(
      (async function* () {
        yield { choices: [{ delta: { content: 'hi' }, finish_reason: null }] }
      })()
    )
    await completesStream(
      { baseURL: 'b', apiKey: 'k', model: 'm' },
      [],
      { purpose: 'filter_explain' }
    )
    expect(hoisted.track).toHaveBeenCalledWith(
      'llm_request_finished',
      expect.objectContaining({ purpose: 'filter_explain', ok: true, stream: true })
    )
  })
})
