import { ipcMain } from 'electron'
import {
  buildPromptDraftFromRegexForm,
  buildPromptDraftFromWizard,
  buildPromptPolishMessages,
  ensurePromptPremise
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-prompt-builder.mjs'
import {
  buildRuleGenerationMessages,
  parseAndNormalizeRuleGeneration
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import {
  buildFilterExplanationMessages,
  pickFilterExplanationConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import { evaluateJobForRegexFilters } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-evaluator.mjs'
import {
  classifyJobListWithLlm,
  pickUsableLlmConfig,
  toListJobView
} from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import {
  completes,
  completesStream,
  extractReasoningContent
} from '@geekgeekrun/utils/gpt-request.mjs'
import { readConfig } from '../config-store'

export const FILTER_AUTHORING_CHANNELS = {
  buildPrompt: 'filter-authoring:build-prompt',
  generateRules: 'filter-authoring:generate-rules',
  explainFilters: 'filter-authoring:explain-filters',
  explainFiltersChunk: 'filter-authoring:explain-filters-chunk',
  evaluate: 'filter-authoring:evaluate',
  evaluateAi: 'filter-authoring:evaluate-ai'
} as const

type PromptBuildPayload = {
  form?: Record<string, unknown>
  wizard?: Record<string, unknown>
  /** 预览区里用户可能在本地草稿上改过再润色，优先用它而不是重建 */
  draft?: string
  mode?: 'local' | 'llm'
}

type RuleGeneratePayload = { prompt?: string }

type FilterExplainPayload = { config?: Record<string, unknown>; requestId?: string }

type EvaluatePayload = {
  config?: Record<string, unknown>
  jobs?: Array<Record<string, unknown>>
  skipMissingFields?: boolean
  prompt?: string
}

async function getLlmConfig() {
  return pickUsableLlmConfig(await readConfig<unknown>('llm.json'))
}

async function polishPrompt(localDraft: string, conditions: Record<string, unknown>) {
  const config = await getLlmConfig()
  if (!config) return { prompt: localDraft, warning: '没有可用的大语言模型配置，已保留本地草稿' }
  try {
    const completion = await completes(config, buildPromptPolishMessages({ draft: localDraft, conditions }), {
      maxTokens: 1200,
      temperature: 0.2
    })
    const polished = ensurePromptPremise(completion?.choices?.[0]?.message?.content)
    if (!polished) return { prompt: localDraft, warning: '模型返回为空，已保留本地草稿' }
    return { prompt: polished, warning: null }
  } catch (err) {
    return {
      prompt: localDraft,
      warning: `润色失败，已保留本地草稿：${err instanceof Error ? err.message : String(err)}`
    }
  }
}

/**
 * Prompt 生成、Prompt→正则、匹配测试共用的主进程 IPC。
 * 渲染层不接触 llm.json / API key，也不直接 import worker 包。
 */
export function registerFilterAuthoringIpc(): () => void {
  const onBuildPrompt = async (_: unknown, payload: PromptBuildPayload = {}) => {
    const draft = typeof payload.draft === 'string' ? payload.draft.trim() : ''
    const localDraft =
      draft ||
      (payload.wizard
        ? buildPromptDraftFromWizard(payload.wizard)
        : buildPromptDraftFromRegexForm(payload.form ?? {}))
    if (payload.mode !== 'llm') return { prompt: localDraft, warning: null }
    return polishPrompt(localDraft, payload.form ?? payload.wizard ?? {})
  }

  const onGenerateRules = async (_: unknown, payload: RuleGeneratePayload = {}) => {
    const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : ''
    if (!prompt) throw new Error('PROMPT_REQUIRED')
    const config = await getLlmConfig()
    if (!config) throw new Error('LLM_CONFIG_MISSING')

    let lastError: unknown = null
    for (let attempt = 0; attempt <= 2; attempt += 1) {
      try {
        const completion = await completes(config, buildRuleGenerationMessages(prompt), {
          maxTokens: 2048,
          temperature: 0.1
        })
        const content = completion?.choices?.[0]?.message?.content
        return {
          ...parseAndNormalizeRuleGeneration(content, { prompt }),
          reasoning: extractReasoningContent(completion)
        }
      } catch (err) {
        lastError = err
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
      }
    }
    throw new Error(
      `生成规则失败（已重试 2 次）：${lastError instanceof Error ? lastError.message : String(lastError)}`
    )
  }

  const onExplainFilters = async (event, payload: FilterExplainPayload = {}) => {
    const config = pickFilterExplanationConfig(payload.config ?? {})
    const llmConfig = await getLlmConfig()
    if (!llmConfig) throw new Error('LLM_CONFIG_MISSING')

    const requestId = typeof payload.requestId === 'string' ? payload.requestId : ''
    const sendChunk = (delta: { type: 'reasoning' | 'content'; delta: string }) => {
      if (!requestId || event.sender.isDestroyed()) return
      event.sender.send(FILTER_AUTHORING_CHANNELS.explainFiltersChunk, {
        requestId,
        ...delta
      })
    }

    const configured = Number(llmConfig.explanationMaxTokens)
    const maxTokens = Number.isFinite(configured) && configured > 0 ? configured : 4096
    const { content, reasoning, finishReason } = await completesStream(
      llmConfig,
      buildFilterExplanationMessages(config),
      { maxTokens, temperature: 0.3 },
      sendChunk
    )
    const explanation = content.trim()
    if (!explanation) {
      if (finishReason === 'length') throw new Error('EMPTY_EXPLANATION_LENGTH')
      if (reasoning.trim()) throw new Error('EMPTY_EXPLANATION_REASONING_ONLY')
      throw new Error('EMPTY_EXPLANATION')
    }
    return { explanation, reasoning: reasoning.trim() }
  }

  const onEvaluate = async (_: unknown, payload: EvaluatePayload = {}) => {
    const jobs = Array.isArray(payload.jobs) ? payload.jobs : []
    const config = payload.config ?? {}
    const skipMissingFields = payload.skipMissingFields === true
    return jobs.map((job) => ({
      job,
      result: evaluateJobForRegexFilters({ job, config, skipMissingFields })
    }))
  }

  const onEvaluateAi = async (_: unknown, payload: EvaluatePayload = {}) => {
    const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : ''
    if (!prompt) throw new Error('PROMPT_REQUIRED')
    const config = await getLlmConfig()
    if (!config) throw new Error('LLM_CONFIG_MISSING')
    const jobs = Array.isArray(payload.jobs) ? payload.jobs : []
    if (!jobs.length) return []
    const listJobs = jobs.map((job, index) => toListJobView({ ...job, __index: index }))
    const decisions = await classifyJobListWithLlm({ llmConfig: config, prompt, jobs: listJobs })
    return jobs.map((job, index) => {
      const decision = decisions[index] ?? { status: 'unknown', reasonType: 'other', reason: '' }
      return {
        job,
        result: {
          matched: decision.status === 'match',
          status: decision.status,
          reason: decision.reason,
          reasonType: decision.reasonType,
          reasons:
            decision.status === 'mismatch'
              ? [{ code: decision.reasonType, label: decision.reason || 'AI 判定不符合', detail: '' }]
              : []
        }
      }
    })
  }

  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.buildPrompt)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateRules)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.explainFilters)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.evaluate)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.evaluateAi)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.buildPrompt, onBuildPrompt)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.generateRules, onGenerateRules)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.explainFilters, onExplainFilters)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.evaluate, onEvaluate)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.evaluateAi, onEvaluateAi)

  return () => {
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.buildPrompt)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateRules)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.explainFilters)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.evaluate)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.evaluateAi)
  }
}
