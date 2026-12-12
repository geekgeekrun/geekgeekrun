<template>
  <div class="oobe-review">
    <div class="oobe-review__grid">
      <section class="oobe-card">
        <div class="oobe-review__card-title">筛选条件</div>
        <div class="oobe-review__rows">
          <div class="oobe-review__row">
            <span class="oobe-review__label">工作地</span>
            <span class="oobe-review__value">
              <span v-if="state.cities.length" class="oobe-tag-list">
                <el-tag v-for="city in state.cities" :key="city" effect="plain" size="small">{{
                  city
                }}</el-tag>
              </span>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
          </div>
          <div class="oobe-review__row">
            <span class="oobe-review__label">工作经验</span>
            <span class="oobe-review__value">
              <span v-if="state.workExpList.length" class="oobe-tag-list">
                <el-tag v-for="exp in state.workExpList" :key="exp" effect="plain" size="small">{{
                  exp
                }}</el-tag>
              </span>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
          </div>
          <div class="oobe-review__row">
            <span class="oobe-review__label">薪资</span>
            <span class="oobe-review__value">
              <template v-if="salaryText.length">
                <span v-for="line in salaryText" :key="line" class="oobe-review__line">{{
                  line
                }}</span>
              </template>
              <span v-else class="oobe-review__muted">不限</span>
            </span>
          </div>
          <div class="oobe-review__row">
            <span class="oobe-review__label">职位类型</span>
            <span class="oobe-review__value">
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
          </div>
        </div>
      </section>

      <section class="oobe-card">
        <div class="oobe-review__card-title">匹配方式与大模型</div>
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
        <div class="oobe-review__divider"></div>
        <div class="oobe-review__row">
          <span class="oobe-review__label">大模型</span>
          <span class="oobe-review__value">
            <template v-if="state.llmIntent === 'yes' && state.llmConfigured">
              <el-tag type="success" effect="plain" size="small">已配置</el-tag>
              <span class="oobe-review__muted">{{ state.llmConfig.model }}</span>
            </template>
            <span v-else class="oobe-review__muted">暂不使用</span>
          </span>
        </div>
      </section>

      <section class="oobe-card oobe-review__wide">
        <div class="oobe-review__card-title">不合适处理</div>
        <div class="oobe-review__not-suit">
          <div v-for="row in notSuitRows" :key="row.key" class="oobe-review__not-suit-row">
            <span class="oobe-review__label">{{ row.label }}</span>
            <span class="oobe-review__value">
              <template v-if="row.conditionSet">
                <span>{{ strategyText(row.strategyField) }}</span>
                <span v-if="scopeText(row)" class="oobe-review__muted"
                  >（{{ scopeText(row) }}）</span
                >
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

    <div class="oobe-review__ai">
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

    <FilterExplanationDialog v-model="reviewVisible" :form="explanationConfig" />
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed, onMounted, ref } from 'vue'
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
import { isMarkStrategy } from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import {
  buildOobeExplanationConfig,
  buildOobeFilterPayload,
  describeSalaryTypes,
  getNotSuitRows,
  getNotSuitScopeName,
  getNotSuitStrategyName,
  toIpcPlain
} from '../model'
const store = useOobeStore()
const state = store.state!

const reviewVisible = ref(false)
const generating = ref(false)
const promptWarning = ref('')
const saving = ref(false)

const isAi = computed(() => state.matchType === 'ai')
const salaryText = computed(() => describeSalaryTypes(state))
const notSuitRows = computed(() => getNotSuitRows(state))
const canAiReview = computed(() => state.llmIntent === 'yes' && state.llmConfigured)
const explanationConfig = computed(() => toIpcPlain(buildOobeExplanationConfig(state)))

function strategyText(field: string): string {
  const value = state.notSuit[field]
  const name = getNotSuitStrategyName(value)
  return name || '仅本次运行跳过'
}

function scopeText(row: { strategyField: string; scopeField: string }): string {
  if (!row.scopeField) return ''
  const strategy = state.notSuit[row.strategyField]
  if (!isMarkStrategy(Number(strategy))) return ''
  return getNotSuitScopeName(state.notSuit[row.scopeField])
}

function buildPromptForm(): Record<string, unknown> {
  return {
    ...buildOobeFilterPayload(state),
    expectCompanies: '',
    blockCompanyNameRegExpStr: '',
    expectJobNameRegExpStr: '',
    expectJobDescRegExpStr: '',
    jobDetailRegExpMatchLogic: 1,
    markAsNotActiveSelectedTimeRange: 0
  }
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
  generating.value = true
  promptWarning.value = ''
  try {
    const form = toIpcPlain(buildPromptForm())
    let result: { prompt: string; warning: string | null }
    try {
      result = await withTimeout(
        window.api.filterAuthoring.buildPrompt({ form, mode: 'llm' }),
        PROMPT_POLISH_TIMEOUT_MS,
        `润色超时（${PROMPT_POLISH_TIMEOUT_MS / 1000} 秒）`
      )
    } catch (err) {
      // 润色失败/超时/模型不可用时至少保留本地草稿，不让流程卡死。
      result = await window.api.filterAuthoring.buildPrompt({ form, mode: 'local' })
      promptWarning.value = `大模型润色失败，已生成可编辑的本地草稿：${
        err instanceof Error ? err.message : String(err)
      }`
    }
    state.llmPrompt = result.prompt
    if (result.warning) {
      promptWarning.value = result.warning
    }
  } catch (err) {
    promptWarning.value = `生成 Prompt 失败：${err instanceof Error ? err.message : String(err)}`
  } finally {
    generating.value = false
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
      await savePreviousFilterHistory(previousConfig)
    } catch (err) {
      console.warn('[oobe] 保存旧筛选条件到历史记录失败', err)
    }
    // 整体覆盖：主进程以模板默认值为底，只写向导里出现的字段。
    await window.api.oobe.saveCompleteConfig(payload)
    await window.api.oobe.complete()
    ElMessage.success({ message: '配置已保存，祝你求职顺利！', grouping: true })
    return true
  } catch (err) {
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

defineExpose({ beforeNext })

onMounted(() => {
  if (isAi.value && (!state.llmPrompt.trim() || !state.llmPromptEdited)) {
    void generatePrompt()
  }
})
</script>
