import { ipcMain } from 'electron'
import { completes } from '@geekgeekrun/utils/gpt-request.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import {
  buildFieldEditMessages,
  normalizeFieldEditResult
} from '@geekgeekrun/geek-auto-start-chat-with-boss/resume-field-edit.mjs'
import { readConfig } from '../../config-store'
import { recordGptCompletionRequest, RequestSceneEnum } from '../../llm-request-log'

/**
 * 简历字段级 AI 辅助。
 *
 * 只改写当前字段：请求只带这一段文字与最小上下文（不含联系方式等个人信息），
 * 结果由渲染层预览确认后才回填。每次尝试都记录用量（场景码 5）。
 */

export const RESUME_FIELD_EDIT_CHANNEL = 'resume-editor:edit-field'

const MAX_ATTEMPTS = 3
const RETRY_BASE_MS = 500

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

interface FieldEditPayload {
  action?: unknown
  fieldLabel?: unknown
  text?: unknown
  instruction?: unknown
  context?: unknown
}

async function safeRecord(record: Record<string, unknown>) {
  try {
    await recordGptCompletionRequest(record)
  } catch (err) {
    console.log('CANNOT_SAVE_LLM_COMPLETION_LOG', err)
  }
}

export function registerResumeFieldEditIpc(): () => void {
  ipcMain.removeHandler(RESUME_FIELD_EDIT_CHANNEL)
  ipcMain.handle(RESUME_FIELD_EDIT_CHANNEL, async (_event, payload: FieldEditPayload = {}) => {
    const text = typeof payload.text === 'string' ? payload.text.trim() : ''
    if (!text) throw new Error('EMPTY_TEXT')
    const messages = buildFieldEditMessages({
      action: typeof payload.action === 'string' ? payload.action : '',
      fieldLabel: typeof payload.fieldLabel === 'string' ? payload.fieldLabel : '',
      text,
      instruction: typeof payload.instruction === 'string' ? payload.instruction : undefined,
      context:
        payload.context && typeof payload.context === 'object'
          ? (payload.context as Record<string, string>)
          : undefined
    })

    const llmConfigList = await readConfig<unknown>('llm.json')
    const config = pickUsableLlmConfig(llmConfigList)
    if (!config) throw new Error('LLM_CONFIG_MISSING')

    let lastError: unknown = new Error('LLM_REQUEST_FAILED')
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const record: Record<string, unknown> = {
        providerCompleteApiUrl: config.providerCompleteApiUrl,
        model: config.model,
        providerApiSecret: config.providerApiSecret,
        requestStartTime: new Date(),
        requestEndTime: null,
        hasError: false,
        errorMessage: '',
        requestScene: RequestSceneEnum.resumeEditing
      }
      try {
        const completion = await completes(config, messages, {
          maxTokens: 4096,
          temperature: 0.3
        })
        Object.assign(record, {
          completionTokens: completion.usage?.completion_tokens ?? null,
          promptCacheHitTokens: completion.usage?.prompt_cache_hit_tokens ?? null,
          promptCacheMissTokens: completion.usage?.prompt_cache_miss_tokens ?? null,
          promptTokens: completion.usage?.prompt_tokens ?? null,
          totalTokens: completion.usage?.total_tokens ?? null
        })
        const result = normalizeFieldEditResult(completion?.choices?.[0]?.message?.content)
        record.requestEndTime = new Date()
        await safeRecord(record)
        return { text: result }
      } catch (err) {
        lastError = err
        record.hasError = true
        record.errorMessage = err instanceof Error ? err.message : String(err)
        record.requestEndTime = new Date()
        await safeRecord(record)
        if (attempt < MAX_ATTEMPTS - 1) await sleep(RETRY_BASE_MS * (attempt + 1))
      }
    }
    throw lastError
  })

  return () => ipcMain.removeHandler(RESUME_FIELD_EDIT_CHANNEL)
}
