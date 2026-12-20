import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * 导入 IPC：抽取 → 大模型 → 规范化。
 *
 * 守住：一次导入只产出一份简历；场景码 4；无模型不发请求；模型输出不可解析时重试。
 */

const state = vi.hoisted(() => ({ handler: null as null | ((...args: unknown[]) => Promise<unknown>) }))

const ipcMainMock = vi.hoisted(() => ({
  handle: vi.fn((channel: string, fn: (...args: unknown[]) => Promise<unknown>) => {
    if (channel === 'resume-library:parse-files') state.handler = fn
  }),
  removeHandler: vi.fn()
}))
vi.mock('electron', () => ({ ipcMain: ipcMainMock }))

const extractResumeInputs = vi.hoisted(() => vi.fn())
vi.mock('./extract', () => ({ extractResumeInputs }))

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
  RequestSceneEnum: { resumeParsing: 4 }
}))

import { registerResumeImportIpc } from './ipc'

const config = {
  providerCompleteApiUrl: 'https://api.example.com',
  providerApiSecret: 'secret',
  model: 'model-x'
}

function completion(content: string) {
  return {
    choices: [{ message: { content } }],
    usage: { completion_tokens: 10, prompt_tokens: 20, total_tokens: 30 }
  }
}

const resumeJson = JSON.stringify({
  name: '张三',
  expectJob: '前端工程师',
  geekWorkExpList: [{ company: 'ACME', positionName: '前端' }]
})

async function call(files = [{ name: 'a.md', bytes: new Uint8Array([1]) }]) {
  return state.handler!(null, { files })
}

beforeEach(() => {
  state.handler = null
  vi.clearAllMocks()
  extractResumeInputs.mockResolvedValue({
    fileNames: ['a.md'],
    texts: [{ name: 'a.md', text: '张三 前端' }],
    imageUrls: [],
    warnings: []
  })
  readConfig.mockResolvedValue([config])
  pickUsableLlmConfig.mockReturnValue(config)
  completes.mockResolvedValue(completion(resumeJson))
  registerResumeImportIpc()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('resume-library:parse-files', () => {
  it('成功时返回规范化简历、警告与模型名，并记录场景码 4', async () => {
    extractResumeInputs.mockResolvedValue({
      fileNames: ['a.md', 'b.pdf'],
      texts: [{ name: 'a.md', text: '张三 前端' }],
      imageUrls: [],
      warnings: ['b.pdf 没有可提取的文字']
    })
    const result = (await call()) as {
      content: { name: string; geekWorkExpList: unknown[] }
      warnings: string[]
      fileNames: string[]
      model: string
    }
    expect(result.content.name).toBe('张三')
    expect(result.content.geekWorkExpList).toHaveLength(1)
    expect(result.warnings).toEqual(['b.pdf 没有可提取的文字'])
    expect(result.fileNames).toEqual(['a.md', 'b.pdf'])
    expect(result.model).toBe('model-x')
    expect(completes.mock.calls[0][2]).toEqual({
      maxTokens: 8192,
      temperature: 0.1,
      purpose: 'resume_parse'
    })
    const messages = completes.mock.calls[0][1]
    expect(messages[1].content).toContain('【文件：a.md】')
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ requestScene: 4, model: 'model-x', totalTokens: 30 })
    )
  })

  it('没有可用模型时不发请求', async () => {
    pickUsableLlmConfig.mockReturnValue(null)
    await expect(call()).rejects.toThrow('LLM_CONFIG_MISSING')
    expect(completes).not.toHaveBeenCalled()
  })

  it('抽取错误直接抛出', async () => {
    extractResumeInputs.mockRejectedValue(new Error('NO_CONTENT'))
    await expect(call()).rejects.toThrow('NO_CONTENT')
    expect(completes).not.toHaveBeenCalled()
  })

  it('模型输出不可解析时重试 3 次，最终以 INVALID_RESUME_JSON 失败', async () => {
    vi.useFakeTimers()
    completes.mockResolvedValue(completion('不是 JSON'))
    const promise = call()
    promise.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).rejects.toThrow('INVALID_RESUME_JSON')
    expect(completes).toHaveBeenCalledTimes(3)
    expect(recordGptCompletionRequest).toHaveBeenCalledTimes(3)
    expect(recordGptCompletionRequest).toHaveBeenCalledWith(
      expect.objectContaining({ requestScene: 4, hasError: true })
    )
  })

  it('服务商余额不足时归类为 INSUFFICIENT_BALANCE', async () => {
    vi.useFakeTimers()
    completes.mockRejectedValue(
      Object.assign(new Error('Insufficient balance'), { status: 402 })
    )
    const promise = call()
    promise.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).rejects.toThrow('INSUFFICIENT_BALANCE')
  })

  it('服务商 5xx 时归类为 SERVER_UNAVAILABLE', async () => {
    vi.useFakeTimers()
    completes.mockRejectedValue(Object.assign(new Error('bad upstream'), { status: 503 }))
    const promise = call()
    promise.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).rejects.toThrow('SERVER_UNAVAILABLE')
  })

  it('带图片时失败给出「模型可能不支持图片」的可操作错误', async () => {
    vi.useFakeTimers()
    extractResumeInputs.mockResolvedValue({
      fileNames: ['a.png'],
      texts: [],
      imageUrls: ['data:image/png;base64,AAA'],
      warnings: []
    })
    completes.mockRejectedValue(new Error('400 invalid image content'))
    const promise = call([{ name: 'a.png', bytes: new Uint8Array([1]) }])
    promise.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    await expect(promise).rejects.toThrow('IMAGE_INPUT_FAILED')
    expect(recordGptCompletionRequest).toHaveBeenCalledTimes(3)
  })

  it('首次失败后重试成功', async () => {
    vi.useFakeTimers()
    completes
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(completion(resumeJson))
    const promise = call()
    await vi.advanceTimersByTimeAsync(1000)
    await expect(promise).resolves.toMatchObject({ model: 'model-x' })
    expect(completes).toHaveBeenCalledTimes(2)
  })
})
