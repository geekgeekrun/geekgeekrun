import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * 字段级 AI 辅助的 IPC。
 *
 * 守住：请求只带当前字段与上下文；无模型时不发请求；失败也记录用量（场景码 5）；
 * 结果为空按失败处理并重试。
 */

const state = vi.hoisted(() => ({ handler: null as null | ((...args: unknown[]) => Promise<unknown>) }))

const ipcMainMock = vi.hoisted(() => ({
  handle: vi.fn((channel: string, fn: (...args: unknown[]) => Promise<unknown>) => {
    if (channel === 'resume-editor:edit-field') state.handler = fn
  }),
  removeHandler: vi.fn()
}))
vi.mock('electron', () => ({ ipcMain: ipcMainMock }))

const completes = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/utils/gpt-request.mjs', () => ({ completes }))

const pickUsableLlmConfig = vi.hoisted(() => vi.fn())
vi.mock('@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs', () => ({
  pickUsableLlmConfig
}))

const readConfig = vi.hoisted(() => vi.fn())
vi.mock('../../config-store', () => ({ readConfig }))

const recordGptCompletionRequest = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('../../llm-request-log', () => ({
  recordGptCompletionRequest,
  RequestSceneEnum: { resumeEditing: 5 }
}))

import { registerResumeFieldEditIpc } from './ipc'

const config = {
  id: '1',
  providerCompleteApiUrl: 'https://api.example.com',
  providerApiSecret: 'secret',
  model: 'model-x'
}

function completion(content: string) {
  return {
    choices: [{ message: { content } }],
    usage: {
      completion_tokens: 10,
      prompt_tokens: 20,
      total_tokens: 30
    }
  }
}

async function call(payload: Record<string, unknown>) {
  return state.handler!(null, payload)
}

beforeEach(() => {
  state.handler = null
  vi.clearAllMocks()
  readConfig.mockResolvedValue([config])
  pickUsableLlmConfig.mockReturnValue(config)
  completes.mockResolvedValue(completion('改写后的内容'))
  registerResumeFieldEditIpc()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('resume-editor:edit-field', () => {
  it('成功时返回规范化文本，并按场景码 5 记录用量', async () => {
    const result = await call({
      action: 'polish',
      fieldLabel: '个人优势',
      text: '熟悉 Vue'
    })
    expect(result).toEqual({ text: '改写后的内容' })
    expect(completes).toHaveBeenCalledWith(
      config,
      expect.arrayContaining([
        expect.objectContaining({ role: 'system' }),
        expect.objectContaining({ role: 'user', content: expect.stringContaining('原文：\n熟悉 Vue') })
      ]),
      { maxTokens: 4096, temperature: 0.3 }
    )
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        requestScene: 5,
        model: 'model-x',
        totalTokens: 30,
        hasError: false
      })
    )
  })

  it('自定义要求透传到 prompt', async () => {
    await call({
      action: 'custom',
      fieldLabel: '工作描述',
      text: '负责开发',
      instruction: '突出量化成果'
    })
    const messages = completes.mock.calls[0][1]
    expect(messages[1].content).toContain('按以下要求改写：突出量化成果')
  })

  it('上下文只拼接白名单字段，误传的个人信息被丢弃', async () => {
    await call({
      action: 'polish',
      fieldLabel: '工作描述',
      text: '负责开发',
      context: { 公司: 'ACME', 电话: '13800000000', 邮箱: 'a@b.com' }
    })
    const messages = completes.mock.calls[0][1]
    expect(messages[1].content).toContain('公司=ACME')
    expect(messages[1].content).not.toContain('13800000000')
    expect(messages[1].content).not.toContain('a@b.com')
  })

  it('没有可用模型时不发请求', async () => {
    pickUsableLlmConfig.mockReturnValue(null)
    await expect(
      call({ action: 'polish', fieldLabel: '个人优势', text: '熟悉 Vue' })
    ).rejects.toThrow('LLM_CONFIG_MISSING')
    expect(completes).not.toHaveBeenCalled()
  })

  it('文本为空时拒绝', async () => {
    await expect(call({ action: 'polish', fieldLabel: '个人优势', text: '   ' })).rejects.toThrow(
      'EMPTY_TEXT'
    )
    expect(completes).not.toHaveBeenCalled()
  })

  it('结果为空时重试 3 次后失败，且每次失败都记录用量', async () => {
    vi.useFakeTimers()
    completes.mockResolvedValue(completion('   '))
    const promise = call({ action: 'polish', fieldLabel: '个人优势', text: '熟悉 Vue' })
    promise.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).rejects.toThrow('EMPTY_RESULT')
    expect(completes).toHaveBeenCalledTimes(3)
    expect(recordGptCompletionRequest).toHaveBeenCalledTimes(3)
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ requestScene: 5, hasError: true, errorMessage: 'EMPTY_RESULT' })
    )
  })

  it('请求失败后重试，成功即返回', async () => {
    vi.useFakeTimers()
    completes
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(completion('改写后的内容'))
    const promise = call({ action: 'polish', fieldLabel: '个人优势', text: '熟悉 Vue' })
    await vi.advanceTimersByTimeAsync(1000)
    await expect(promise).resolves.toEqual({ text: '改写后的内容' })
    expect(completes).toHaveBeenCalledTimes(2)
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ hasError: true, errorMessage: 'network' })
    )
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ hasError: false })
    )
  })
})
