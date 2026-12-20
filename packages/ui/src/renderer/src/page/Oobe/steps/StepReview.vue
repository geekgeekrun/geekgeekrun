<template>
  <div class="oobe-review">
    <div class="oobe-review__grid">
      <section class="oobe-card oobe-review__wide">
        <div class="oobe-review__card-title">匹配方式</div>
        <div class="oobe-review__mode">
          <span class="oobe-review__mode-icon">
            <el-icon><component :is="state.matchType === 'ai' ? MagicStick : Search" /></el-icon>
          </span>
          <div>
            <div class="oobe-review__mode-title">
              {{ state.matchType === 'ai' ? '使用大模型匹配' : '字符串 / 正则匹配' }}
            </div>
            <div class="oobe-review__muted">
              {{
                state.matchType === 'ai'
                  ? '运行时由大模型逐条判断职位是否匹配。'
                  : '按职位名称、类型、描述的正则条件判断。'
              }}
            </div>
          </div>
        </div>
      </section>

      <section v-if="!isAi" class="oobe-card oobe-review__wide">
        <div class="oobe-review__table" role="table" aria-label="筛选条件与不合适处理">
          <div class="oobe-review__table-head" role="row">
            <span role="columnheader">筛选条件</span>
            <span role="columnheader">筛选值</span>
            <span role="columnheader">不合适处理</span>
          </div>
          <div class="oobe-review__table-row" role="row">
            <span class="oobe-review__table-label" role="cell">工作地</span>
            <span class="oobe-review__table-value" role="cell">
              <span v-if="state.cities.length" class="oobe-tag-list">
                <el-tag v-for="city in state.cities" :key="city" effect="plain" size="small">{{
                  city
                }}</el-tag>
              </span>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
            <span class="oobe-review__table-strategy" role="cell">
              <template v-if="state.cities.length">{{
                strategyText('expectCityNotMatchStrategy')
              }}</template>
              <span v-else class="oobe-review__muted">未设置该条件</span>
            </span>
          </div>
          <div class="oobe-review__table-row" role="row">
            <span class="oobe-review__table-label" role="cell">工作经验</span>
            <span class="oobe-review__table-value" role="cell">
              <span v-if="state.workExpList.length" class="oobe-tag-list">
                <el-tag v-for="exp in state.workExpList" :key="exp" effect="plain" size="small">{{
                  exp
                }}</el-tag>
              </span>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
            <span class="oobe-review__table-strategy" role="cell">
              <template v-if="state.workExpList.length">{{
                strategyText('expectWorkExpNotMatchStrategy')
              }}</template>
              <span v-else class="oobe-review__muted">未设置该条件</span>
            </span>
          </div>
          <div class="oobe-review__table-row" role="row">
            <span class="oobe-review__table-label" role="cell">薪资</span>
            <span class="oobe-review__table-value" role="cell">
              <template v-if="salaryText.length">
                <span v-for="line in salaryText" :key="line" class="oobe-review__line">{{
                  line
                }}</span>
              </template>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
            <span class="oobe-review__table-strategy" role="cell">
              <template v-if="salaryText.length">{{
                strategyText('expectSalaryNotMatchStrategy')
              }}</template>
              <span v-else class="oobe-review__muted">未设置该条件</span>
            </span>
          </div>
          <div class="oobe-review__table-row" role="row">
            <span class="oobe-review__table-label" role="cell">职位类型</span>
            <span class="oobe-review__table-value" role="cell">
              <span v-if="state.jobTypeNames.length" class="oobe-tag-list">
                <el-tag
                  v-for="name in state.jobTypeNames"
                  :key="name"
                  effect="plain"
                  size="small"
                  >{{ name }}</el-tag
                >
              </span>
              <span v-else-if="state.jobTypeRegExp" class="oobe-review__muted"
                >已通过主面板配置</span
              >
              <span v-else class="oobe-review__muted">不限</span>
            </span>
            <span class="oobe-review__table-strategy" role="cell">
              <template v-if="state.jobTypeNames.length || state.jobTypeRegExp">
                {{ strategyText('jobNotMatchStrategy') }}
              </template>
              <span v-else class="oobe-review__muted">未设置该条件</span>
            </span>
          </div>
        </div>
      </section>

      <section v-if="isAi" class="oobe-card oobe-review__wide">
        <div class="oobe-review__prompt-head">
          <div>
            <div class="oobe-review__card-title">AI 筛选 Prompt</div>
            <div class="oobe-review__muted">
              系统已根据你的条件生成草稿。可以直接修改；修改后不会再次自动覆盖。
            </div>
          </div>
          <el-button
            class="oobe-btn oobe-btn--soft"
            :loading="generating"
            :disabled="saving"
            @click="generatePrompt({ force: true })"
          >
            <el-icon v-if="!generating"><Refresh /></el-icon>
            重新生成
          </el-button>
        </div>
        <el-input
          v-model="state.llmPrompt"
          type="textarea"
          :autosize="{ minRows: 5, maxRows: 10 }"
          class="oobe-review__prompt"
          :disabled="generating"
          placeholder="正在生成筛选 Prompt…"
          @input="state.llmPromptEdited = true"
        />
        <div v-if="promptWarning" class="oobe-inline-warning">
          <el-icon><WarningFilled /></el-icon>
          {{ promptWarning }}
        </div>
        <div v-if="generating" class="oobe-review__generating">
          <el-icon class="is-loading"><Loading /></el-icon>
          正在让大模型润色 Prompt…
        </div>
      </section>
    </div>

    <div v-if="!isAi" class="oobe-review__ai">
      <div class="oobe-review__ai-copy">
        <b>AI 复核</b>
        <span v-if="canAiReview"
          >让大模型检查你的筛选条件是否合理。只做解读，不会修改或保存配置。</span
        >
        <span v-else>配置大模型后，可以让 AI 复核筛选条件是否合理。</span>
      </div>
      <el-tooltip :disabled="canAiReview" content="需要先选择使用大模型并完成配置" placement="top">
        <span>
          <el-button
            class="oobe-btn oobe-btn--soft"
            :disabled="!canAiReview"
            data-testid="oobe-ai-review"
            @click="reviewVisible = true"
          >
            <el-icon><MagicStick /></el-icon>
            AI 复核
          </el-button>
        </span>
      </el-tooltip>
    </div>

    <div class="oobe-review__footnote">
      <el-icon><InfoFilled /></el-icon>
      完成向导后会整体覆盖现有筛选与搜索条件；未在向导中出现的项（期望公司、活跃度等）会恢复默认值。
    </div>

    <FilterExplanationDialog
      v-model="reviewVisible"
      :form="explanationConfig"
      scope-selection-hidden
      surface="oobe_review"
    />
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElIcon, ElMessage } from 'element-plus'
import {
  InfoFilled,
  Loading,
  MagicStick,
  Refresh,
  Search,
  WarningFilled
} from '@element-plus/icons-vue'
import FilterExplanationDialog from '@renderer/features/filter-authoring/FilterExplanationDialog.vue'
import { savePreviousFilterHistory } from '@renderer/features/filter-authoring/filter-assets'
import { pickSearchConditions } from '@renderer/features/JobSourceDragOrderer/search-conditions'
import {
  buildOobeExplanationConfig,
  buildOobeFilterPayload,
  buildOobePromptForm,
  describeSalaryTypes,
  getNotSuitStrategyName,
  toIpcPlain
} from '../model'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!
const emit = defineEmits<{ 'busy-change': [value: boolean] }>()

const reviewVisible = ref(false)
const generating = ref(false)
const promptWarning = ref('')
const saving = ref(false)

let activePromptRequestId = ''
let promptRequestAborted = false
let disposed = false

function setGenerating(value: boolean): void {
  generating.value = value
  emit('busy-change', value)
}

function createPromptRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `oobe-prompt-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function cancelActivePromptRequest(): void {
  const requestId = activePromptRequestId
  activePromptRequestId = ''
  if (!requestId) return
  promptRequestAborted = true
  void window.api.filterAuthoring.cancelBuildPrompt(requestId).catch(() => {})
}

const isAi = computed(() => state.matchType === 'ai')
const salaryText = computed(() => describeSalaryTypes(state))
const canAiReview = computed(() => state.llmIntent === 'yes' && state.llmConfigured)
const explanationConfig = computed(() => toIpcPlain(buildOobeExplanationConfig(state)))

function strategyText(field: string): string {
  const value = state.notSuit[field]
  const name = getNotSuitStrategyName(value)
  return name || '仅本次运行跳过'
}

const PROMPT_POLISH_TIMEOUT_MS = 45_000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

async function generatePrompt({ force = false } = {}): Promise<void> {
  if (!isAi.value || generating.value) return
  if (!force && state.llmPrompt.trim() && state.llmPromptEdited) return
  const requestId = createPromptRequestId()
  activePromptRequestId = requestId
  promptRequestAborted = false
  setGenerating(true)
  promptWarning.value = ''
  try {
    const form = toIpcPlain(buildOobePromptForm(state))
    let result: { prompt: string; warning: string | null }
    let mode: 'llm' | 'local' = 'llm'
    let fallback = false
    try {
      result = await withTimeout(
        window.api.filterAuthoring.buildPrompt({ form, mode: 'llm', requestId }),
        PROMPT_POLISH_TIMEOUT_MS,
        `润色超时（${PROMPT_POLISH_TIMEOUT_MS / 1000} 秒）`
      )
    } catch (err) {
      // 用户已经离开：不要再回落本地草稿，也不要更新已卸载的页面
      if (promptRequestAborted || disposed) return
      // 润色失败/超时/模型不可用时至少保留本地草稿，不让流程卡死。
      mode = 'local'
      fallback = true
      result = await window.api.filterAuthoring.buildPrompt({ form, mode: 'local' })
      promptWarning.value = `大模型润色失败，已生成可编辑的本地草稿：${
        err instanceof Error ? err.message : String(err)
      }`
    }
    if (promptRequestAborted || disposed) return
    state.llmPrompt = result.prompt
    if (result.warning) {
      promptWarning.value = result.warning
    }
    oobeGtag('oobe_prompt_generated', {
      mode,
      fallback,
      warning: Boolean(promptWarning.value)
    })
  } catch (err) {
    if (promptRequestAborted || disposed) return
    promptWarning.value = `生成 Prompt 失败：${err instanceof Error ? err.message : String(err)}`
  } finally {
    if (activePromptRequestId === requestId) activePromptRequestId = ''
    if (!disposed) setGenerating(false)
  }
}

async function beforeNext(): Promise<boolean> {
  if (saving.value) return false
  if (isAi.value && !state.llmPrompt.trim()) {
    if (generating.value) {
      ElMessage.warning({ message: '筛选 Prompt 正在生成，请稍候', grouping: true })
      return false
    }
    await generatePrompt({ force: true })
    if (!state.llmPrompt.trim()) {
      ElMessage.error({
        message: 'AI 匹配需要一份筛选 Prompt，请点击「重新生成」或手动填写',
        grouping: true
      })
      return false
    }
  }

  saving.value = true
  try {
    const payload = toIpcPlain(buildOobeFilterPayload(state))
    // 覆盖前先把旧配置里真正设置过的筛选条件存进历史；失败只记日志，不阻断保存。
    try {
      const previousConfig = await window.api.oobe.getPreviousBossConfig()
      // 整体覆盖后 boss.json 的搜索条件会被重置为模板默认值；旧搜索条件必须在
      // 第一次覆盖前抓取，供搜索条件步骤收尾时判断是否变化并写入历史。
      if (state.previousSearchConditions === null) {
        state.previousSearchConditions = pickSearchConditions(previousConfig)
      }
      await savePreviousFilterHistory(previousConfig)
    } catch (err) {
      console.warn('[oobe] 保存旧筛选条件到历史记录失败', err)
    }
    // 整体覆盖：主进程以模板默认值为底，只写向导里出现的字段。
    // 完成标志不在这里写——后面还有「搜索条件」步骤，由该步骤收尾时写入。
    await window.api.oobe.saveCompleteConfig(payload)
    oobeGtag('oobe_config_saved', {
      screen_key: 'review',
      match_type: state.matchType,
      llm_intent: state.llmIntent ?? 'unset'
    })
    ElMessage.success({ message: '配置已保存', grouping: true })
    return true
  } catch (err) {
    oobeGtag('oobe_config_save_failed', {
      screen_key: 'review',
      error_code: 'write_failed'
    })
    ElMessage.error({
      message: `保存配置失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true,
      duration: 8000
    })
    return false
  } finally {
    saving.value = false
  }
}

function cancelGeneratingPrompt(): void {
  if (!generating.value) return
  cancelActivePromptRequest()
  setGenerating(false)
}

defineExpose({ beforeNext, cancelGeneratingPrompt })

onMounted(() => {
  if (isAi.value && (!state.llmPrompt.trim() || !state.llmPromptEdited)) {
    void generatePrompt()
  }
})

onBeforeUnmount(() => {
  disposed = true
  cancelActivePromptRequest()
  if (generating.value) setGenerating(false)
})
</script>
