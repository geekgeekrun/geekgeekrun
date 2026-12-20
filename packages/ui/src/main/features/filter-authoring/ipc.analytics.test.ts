import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => unknown>(),
  readConfig: vi.fn(),
  completes: vi.fn(),
  completesStream: vi.fn(),
  extractReasoningContent: vi.fn(() => '推理内容')
}))

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn() },
  ipcMain: {
    handle: (channel: string, fn: (...args: any[]) => unknown) => {
      state.handlers.set(channel, fn)
    },
    removeHandler: (channel: string) => state.handlers.delete(channel)
  }
}))
vi.mock('../config-store', () => ({ readConfig: state.readConfig }))
vi.mock('@geekgeekrun/utils/gpt-request.mjs', () => ({
  completes: state.completes,
  completesStream: state.completesStream,
  extractReasoningContent: state.extractReasoningContent
}))

import { registerFilterAuthoringIpc, FILTER_AUTHORING_CHANNELS } from './ipc'

beforeEach(() => {
  vi.clearAllMocks()
  state.handlers.clear()
  state.readConfig.mockResolvedValue([
    {
      providerCompleteApiUrl: 'https://api.example.com/v1',
      providerApiSecret: 'test-provider-secret',
      model: 'test-model',
      enabled: true
    }
  ])
  state.completes.mockResolvedValue({
    choices: [
      {
        message: {
          content: JSON.stringify({
            jobSourceList: [{ type: 'expect', enabled: true }],
            staticCombineRecommendJobFilterConditions: []
          })
        }
      }
    ]
  })
  registerFilterAuthoringIpc()
})

describe('filter-authoring:generate-search-conditions 埋点', () => {
  it('调用 LLM 时携带 purpose=search_conditions_generate', async () => {
    const handler = state.handlers.get(FILTER_AUTHORING_CHANNELS.generateSearchConditions)!
    const result = (await handler({}, { form: { expectCityList: ['杭州'] } })) as {
      jobSourceList: unknown[]
      reasoning: string
    }
    expect(state.completes).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'test-model' }),
      expect.any(Array),
      expect.objectContaining({
        maxTokens: 2048,
        temperature: 0.1,
        purpose: 'search_conditions_generate'
      })
    )
    expect(result.reasoning).toBe('推理内容')
    expect(Array.isArray(result.jobSourceList)).toBe(true)
  })

  it('缺少可用大模型配置时抛 LLM_CONFIG_MISSING，不调用模型', async () => {
    state.readConfig.mockResolvedValue([])
    const handler = state.handlers.get(FILTER_AUTHORING_CHANNELS.generateSearchConditions)!
    await expect(handler({}, { form: {} })).rejects.toThrow('LLM_CONFIG_MISSING')
    expect(state.completes).not.toHaveBeenCalled()
  })
})
