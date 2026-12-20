import { ipcMain } from 'electron'
import { completes } from '@geekgeekrun/utils/gpt-request.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import {
  buildResumeImportMessages,
  normalizeImportedResume,
  RESUME_IMPORT_MAX_ATTEMPTS,
  RESUME_IMPORT_MAX_TOKENS,
  RESUME_IMPORT_TEMPERATURE
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-import.mjs'
import { readConfig } from '../../config-store'
import { recordGptCompletionRequest, RequestSceneEnum } from '../../llm-request-log'
import { classifyLlmError } from '../../llm-error'
import { extractResumeInputs, type ResumeImportFilePayload } from './extract'
import type { ResumeContent } from '../../../../common/utils/resume'

/**
 * 简历文件导入：抽取 → 大模型结构化解析 → 规范化。
 *
 * 一次导入只产出一份简历；失败也记录 LLM 用量（场景码 4）。密钥只在本进程内使用。
 */

export const RESUME_IMPORT_CHANNEL = 'resume-library:parse-files'

const RETRY_BASE_MS = 500

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export interface ResumeImportResult {
  content: ResumeContent
  warnings: string[]
  fileNames: string[]
  model: string
}

async function safeRecord(record: Record<string, unknown>) {
  try {
    await recordGptCompletionRequest(record)
  } catch (err) {
    console.log('CANNOT_SAVE_LLM_COMPLETION_LOG', err)
  }
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  throw new Error('INVALID_FILE_PAYLOAD')
}

export function registerResumeImportIpc(): () => void {
  ipcMain.removeHandler(RESUME_IMPORT_CHANNEL)
  ipcMain.handle(RESUME_IMPORT_CHANNEL, async (_event, payload: { files?: unknown } = {}) => {
    const rawFiles = Array.isArray(payload?.files) ? payload.files : []
    const files: ResumeImportFilePayload[] = rawFiles.map((file) => {
      const source = (file ?? {}) as { name?: unknown; bytes?: unknown }
      return {
        name: typeof source.name === 'string' ? source.name : '',
        bytes: toBytes(source.bytes)
      }
    })

    const extracted = await extractResumeInputs(files)
    const messages = buildResumeImportMessages({
      texts: extracted.texts,
      imageUrls: extracted.imageUrls
    })

    const llmConfigList = await readConfig<unknown>('llm.json')
    const config = pickUsableLlmConfig(llmConfigList)
    if (!config) throw new Error('LLM_CONFIG_MISSING')

    let lastError: unknown = new Error('LLM_REQUEST_FAILED')
    const hasImages = extracted.imageUrls.length > 0
    for (let attempt = 0; attempt < RESUME_IMPORT_MAX_ATTEMPTS; attempt += 1) {
      const record: Record<string, unknown> = {
        providerCompleteApiUrl: config.providerCompleteApiUrl,
        model: config.model,
        providerApiSecret: config.providerApiSecret,
        requestStartTime: new Date(),
        requestEndTime: null,
        hasError: false,
        errorMessage: '',
        requestScene: RequestSceneEnum.resumeParsing
      }
      try {
        const completion = await completes(config, messages, {
          maxTokens: RESUME_IMPORT_MAX_TOKENS,
          temperature: RESUME_IMPORT_TEMPERATURE,
          purpose: 'resume_parse'
        })
        Object.assign(record, {
          completionTokens: completion.usage?.completion_tokens ?? null,
          promptCacheHitTokens: completion.usage?.prompt_cache_hit_tokens ?? null,
          promptCacheMissTokens: completion.usage?.prompt_cache_miss_tokens ?? null,
          promptTokens: completion.usage?.prompt_tokens ?? null,
          totalTokens: completion.usage?.total_tokens ?? null
        })
        const content = normalizeImportedResume(completion?.choices?.[0]?.message?.content)
        record.requestEndTime = new Date()
        await safeRecord(record)
        return {
          content: content as unknown as ResumeContent,
          warnings: extracted.warnings,
          fileNames: extracted.fileNames,
          model: config.model
        } satisfies ResumeImportResult
      } catch (err) {
        lastError = err
        record.hasError = true
        record.errorMessage = err instanceof Error ? err.message : String(err)
        record.requestEndTime = new Date()
        await safeRecord(record)
        if (attempt < RESUME_IMPORT_MAX_ATTEMPTS - 1) {
          await sleep(RETRY_BASE_MS * (attempt + 1))
        }
      }
    }
    const lastMessage = lastError instanceof Error ? lastError.message : String(lastError)
    // 模型输出的结构问题优先原样抛给界面（会映射成「解析失败」，不会编造内容）
    if (lastMessage.includes('INVALID_RESUME_JSON') || lastMessage.includes('EMPTY_RESUME')) {
      throw lastError
    }
    if (hasImages) {
      // 带图片的请求失败时，最常见原因是当前模型不支持图片输入；给出可操作的提示
      throw new Error(
        `IMAGE_INPUT_FAILED：当前模型可能不支持图片输入或调用失败（${lastMessage}）`
      )
    }
    const { code, detail } = classifyLlmError(lastError)
    throw new Error(`${code}：${detail || '模型调用失败'}`)
  })

  return () => ipcMain.removeHandler(RESUME_IMPORT_CHANNEL)
}
