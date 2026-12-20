import { BrowserWindow, ipcMain } from 'electron'
import {
  buildPromptDraftFromRegexForm,
  buildPromptDraftFromWizard,
  buildPromptPolishMessages,
  ensurePromptPremise,
  pickPolishMaxTokens
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-prompt-builder.mjs'
import {
  buildRuleGenerationMessages,
  parseAndNormalizeRuleGeneration
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import {
  buildFilterExplanationMessages,
  pickFilterExplanationConfig
} from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import {
  buildSearchConditionGenerationMessages,
  parseAndNormalizeSearchConditions
} from '@geekgeekrun/geek-auto-start-chat-with-boss/search-condition-generator.mjs'
import { pickUsableLlmConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/llm-job-filter.mjs'
import {
  completes,
  completesStream,
  extractReasoningContent
} from '@geekgeekrun/utils/gpt-request.mjs'
import { readConfig } from '../config-store'
import { openPromptWizardWindow } from './prompt-wizard-window'

export const FILTER_AUTHORING_CHANNELS = {
  buildPrompt: 'filter-authoring:build-prompt',
  cancelBuildPrompt: 'filter-authoring:cancel-build-prompt',
  generateRules: 'filter-authoring:generate-rules',
  generateSearchConditions: 'filter-authoring:generate-search-conditions',
  explainFilters: 'filter-authoring:explain-filters',
  explainFiltersChunk: 'filter-authoring:explain-filters-chunk',
  openWizard: 'filter-authoring:open-wizard'
} as const

type PromptBuildPayload = {
  form?: Record<string, unknown>
  wizard?: Record<string, unknown>
  /** 预览区里用户可能在本地草稿上改过再润色，优先用它而不是重建 */
  draft?: string
  mode?: 'local' | 'llm'
  /** 调用方生成的请求 id，用于离开页面时取消仍在进行的润色 */
  requestId?: string
}

type RuleGeneratePayload = { prompt?: string }
type SearchConditionGeneratePayload = { form?: Record<string, unknown> }

type FilterExplainPayload = {
  config?: Record<string, unknown>
  requestId?: string
  /** 向导隐藏了标记范围选择，提示词不应把它描述成可选项 */
  scopeSelectionHidden?: boolean
}

async function getLlmConfig() {
  return pickUsableLlmConfig(await readConfig<unknown>('llm.json'))
}

async function polishPrompt(
  localDraft: string,
  conditions: Record<string, unknown>,
  signal?: AbortSignal
) {
  const config = await getLlmConfig()
  if (!config) return { prompt: localDraft, warning: '没有可用的大语言模型配置，已保留本地草稿' }
  // 推理模型的思考过程也占 max_tokens，预算给小了最终回答为空（见 pickPolishMaxTokens）
  const maxTokens = pickPolishMaxTokens(config)
  let failure = '模型返回为空'
  for (let attempt = 0; attempt <= 1; attempt += 1) {
    try {
      const completion = await completes(
        config,
        buildPromptPolishMessages({ draft: localDraft, conditions }),
        { maxTokens, temperature: 0.2, signal, purpose: 'prompt_polish' }
      )
      const choice = completion?.choices?.[0]
      const polished = ensurePromptPremise(choice?.message?.content)
      if (polished) return { prompt: polished, warning: null }
      failure =
        choice?.finish_reason === 'length'
          ? `模型输出被截断（思考过程占满了 ${maxTokens} token 预算，可调大该模型的「解读最大输出 token」）`
          : extractReasoningContent(completion)
            ? '模型只返回了思考内容、没有最终回答'
            : '模型返回为空'
    } catch (err) {
      // 用户离开页面导致的取消不该被当成润色失败再重试/回落本地草稿
      if (signal?.aborted) throw err
      failure = err instanceof Error ? err.message : String(err)
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 500))
      if (signal?.aborted) throw new Error('PROMPT_BUILD_ABORTED')
    }
  }
  return { prompt: localDraft, warning: `润色失败，已保留本地草稿：${failure}` }
}

/**
 * Prompt 生成、Prompt→正则、筛选解释共用的主进程 IPC。
 * 渲染层不接触 llm.json / API key，也不直接 import worker 包。
 */
export function registerFilterAuthoringIpc(): () => void {
  const buildPromptControllers = new Map<string, AbortController>()

  const onBuildPrompt = async (_: unknown, payload: PromptBuildPayload = {}) => {
    const draft = typeof payload.draft === 'string' ? payload.draft.trim() : ''
    const localDraft =
      draft ||
      (payload.wizard
        ? buildPromptDraftFromWizard(payload.wizard)
        : buildPromptDraftFromRegexForm(payload.form ?? {}))
    if (payload.mode !== 'llm') return { prompt: localDraft, warning: null }

    const requestId = typeof payload.requestId === 'string' ? payload.requestId : ''
    const controller = requestId ? new AbortController() : null
    if (controller) {
      // 同一 id 重复发起时先取消旧请求，避免两个结果互相覆盖
      buildPromptControllers.get(requestId)?.abort()
      buildPromptControllers.set(requestId, controller)
    }
    try {
      return await polishPrompt(
        localDraft,
        payload.form ?? payload.wizard ?? {},
        controller?.signal
      )
    } finally {
      if (controller && buildPromptControllers.get(requestId) === controller) {
        buildPromptControllers.delete(requestId)
      }
    }
  }

  const onCancelBuildPrompt = (_: unknown, requestId: unknown) => {
    const id = typeof requestId === 'string' ? requestId : ''
    const controller = id ? buildPromptControllers.get(id) : undefined
    if (!controller) return false
    controller.abort()
    buildPromptControllers.delete(id)
    return true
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
          temperature: 0.1,
          purpose: 'rules_generate'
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

  const onGenerateSearchConditions = async (
    _: unknown,
    payload: SearchConditionGeneratePayload = {}
  ) => {
    const config = await getLlmConfig()
    if (!config) throw new Error('LLM_CONFIG_MISSING')
    const filterForm = payload.form ?? {}
    const messages = buildSearchConditionGenerationMessages(filterForm)
    let lastError: unknown = null
    for (let attempt = 0; attempt <= 2; attempt += 1) {
      try {
        const completion = await completes(config, messages, {
          maxTokens: 2048,
          temperature: 0.1,
          purpose: 'search_conditions_generate'
        })
        const content = completion?.choices?.[0]?.message?.content
        return {
          ...parseAndNormalizeSearchConditions(content, { filterForm }),
          reasoning: extractReasoningContent(completion)
        }
      } catch (err) {
        lastError = err
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)))
      }
    }
    throw new Error(
      `生成搜索条件失败（已重试 2 次）：${lastError instanceof Error ? lastError.message : String(lastError)}`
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
      buildFilterExplanationMessages(config, {
        scopeSelectionHidden: payload.scopeSelectionHidden === true
      }),
      { maxTokens, temperature: 0.3, purpose: 'filter_explain' },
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

  const onOpenWizard = async (
    event: Electron.IpcMainInvokeEvent,
    payload: {
      showCompanyDescription?: boolean
      initialNotSuitConfig?: Record<string, number>
      initialActiveRange?: number
    } = {}
  ) =>
    openPromptWizardWindow(
      {
        showCompanyDescription: payload.showCompanyDescription !== false,
        initialNotSuitConfig: payload.initialNotSuitConfig ?? {},
        initialActiveRange: Number(payload.initialActiveRange) || 0
      },
      BrowserWindow.fromWebContents(event.sender)
    )

  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.buildPrompt)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.cancelBuildPrompt)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateRules)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateSearchConditions)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.explainFilters)
  ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.openWizard)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.buildPrompt, onBuildPrompt)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.cancelBuildPrompt, onCancelBuildPrompt)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.generateRules, onGenerateRules)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.generateSearchConditions, onGenerateSearchConditions)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.explainFilters, onExplainFilters)
  ipcMain.handle(FILTER_AUTHORING_CHANNELS.openWizard, onOpenWizard)

  return () => {
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.buildPrompt)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.cancelBuildPrompt)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateRules)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.generateSearchConditions)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.explainFilters)
    ipcMain.removeHandler(FILTER_AUTHORING_CHANNELS.openWizard)
    for (const controller of buildPromptControllers.values()) controller.abort()
    buildPromptControllers.clear()
  }
}
