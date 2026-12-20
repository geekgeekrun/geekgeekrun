<template>
  <div class="prompt-authoring">
    <div class="prompt-authoring__toolbar">
      <template v-if="section !== 'rule'">
        <el-button size="small" :loading="generating" @click="handleBuildFromForm"
          >从当前字符串/正则匹配规则生成 Prompt</el-button
        >
        <el-button size="small" :loading="generating" @click="openWizard('prompt')"
          >用向导生成 Prompt</el-button
        >
      </template>
      <template v-if="section !== 'prompt'">
        <el-button size="small" :loading="ruleLoading" @click="openManualRuleDialog"
          >使用大模型生成筛选条件</el-button
        >
        <el-button size="small" @click="explanationVisible = true"
          >使用大模型解读筛选条件</el-button
        >
      </template>
    </div>

    <el-dialog
      v-if="section !== 'rule'"
      v-model="previewVisible"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      title="Prompt 预览"
      width="680px"
      @closed="previewNotSuitConfig = null"
    >
      <el-alert v-if="previewWarning" :title="previewWarning" type="warning" :closable="false" />
      <el-input v-model="previewPrompt" type="textarea" :autosize="{ minRows: 8 }" mt10px />
      <template #footer>
        <div class="prompt-preview__footer">
          <el-button :loading="polishing" :disabled="!previewPrompt.trim()" @click="handlePolish">
            AI 润色
          </el-button>
          <div>
            <el-button @click="previewVisible = false">取消</el-button>
            <el-button type="primary" @click="applyPreview">应用到 Prompt</el-button>
          </div>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-if="section !== 'prompt'"
      v-model="manualRuleVisible"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      title="输入 Prompt 生成正则"
      width="680px"
      @closed="persistManualRulePrompt"
    >
      <div font-size-12px class="color-#999" line-height-1.6em mb8px>
        这里输入的 Prompt 只用于本次生成，不会覆盖职位筛选条件里的
        Prompt；草稿会自动保留，下次打开窗口时回显。
      </div>
      <el-input
        v-model="manualRulePrompt"
        type="textarea"
        :autosize="{ minRows: 6 }"
        placeholder="这里不知道怎么填？试试下方 用向导生成Prompt 按钮"
        @input="persistManualRulePrompt"
      />
      <template #footer>
        <div class="manual-rule__footer">
          <el-button :loading="generating" @click="openWizard('rule')">用向导生成Prompt</el-button>
          <div>
            <el-button @click="manualRuleVisible = false">取消</el-button>
            <el-button type="primary" :loading="ruleLoading" @click="generateManualRules"
              >生成规则</el-button
            >
          </div>
        </div>
      </template>
    </el-dialog>

    <FilterExplanationDialog
      v-if="section !== 'prompt'"
      v-model="explanationVisible"
      :form="form"
    />

    <el-dialog
      v-if="section !== 'prompt'"
      v-model="ruleVisible"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      title="生成的正则/字符串预览"
      width="900px"
    >
      <el-alert
        v-if="ruleErrors.length"
        type="warning"
        :closable="false"
        :title="`有 ${ruleErrors.length} 个字段未通过校验，已忽略`"
      >
        <div v-for="error in ruleErrors" :key="error" font-size-12px>{{ error }}</div>
      </el-alert>
      <div v-if="!ruleEntries.length" mt10px class="color-#999">没有生成可用的字段</div>
      <el-table v-else :data="ruleEntries" size="small" mt10px :span-method="ruleSpanMethod">
        <el-table-column prop="label" label="字段" width="210" />
        <el-table-column prop="value" label="生成内容" min-width="220">
          <template #default="{ row }">
            <span :class="{ 'rule-preview__unavailable': row.unavailable }">{{ row.value }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="handling" label="不合适时怎么处理" width="190">
          <template #default="{ row }">
            <span
              :class="{
                'rule-preview__not-applicable': row.handling === RULE_PREVIEW_NOT_APPLICABLE
              }"
              >{{ row.handling }}</span
            >
          </template>
        </el-table-column>
        <el-table-column prop="scope" label="不合适标注范围" width="170">
          <template #default="{ row }">
            <span
              :class="{
                'rule-preview__not-applicable': row.scope === RULE_PREVIEW_NOT_APPLICABLE
              }"
              >{{ row.scope }}</span
            >
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <div class="rule-preview__footer">
          <el-tooltip v-if="ruleReasoning" placement="top" :show-after="200">
            <template #content>
              <div
                style="
                  max-width: 480px;
                  max-height: 50vh;
                  overflow: auto;
                  white-space: pre-wrap;
                  word-break: break-word;
                  line-height: 1.6;
                "
              >
                {{ ruleReasoning }}
              </div>
            </template>
            <span class="rule-preview__reasoning">
              <el-icon><InfoFilled /></el-icon>
              查看深度思考
            </span>
          </el-tooltip>
          <div class="rule-preview__actions">
            <el-button @click="ruleVisible = false">取消</el-button>
            <el-button type="primary" :disabled="!ruleEntries.length" @click="applyRules"
              >应用到表单</el-button
            >
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { InfoFilled } from '@element-plus/icons-vue'
import type { WizardConditions } from './PromptWizardPanel.vue'
import FilterExplanationDialog from './FilterExplanationDialog.vue'
import {
  RULE_PREVIEW_NOT_APPLICABLE,
  computeRulePreviewRowSpans,
  describeGeneratedRuleFields
} from './filter-rule-preview'
import {
  applyFilterRuleFields,
  readFilterRulePromptDraft,
  savePromptHistory,
  saveRegexHistory,
  toIpcPlain,
  writeFilterRulePromptDraft
} from './filter-assets'
import { pickNotSuitConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { ANALYTICS_SCENES, FILTER_AUTHORING_ANALYTICS_EVENTS } from '../../../../common/analyticsEvents'
import { classifyRulesGenerateError } from './explanation-error'

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.filterAuthoring, ...params })
}

const props = withDefaults(
  defineProps<{ form: Record<string, any>; section?: 'all' | 'prompt' | 'rule' }>(),
  { section: 'all' }
)

const generating = ref(false)
const polishing = ref(false)
const previewVisible = ref(false)
const previewPrompt = ref('')
const previewWarning = ref<string | null>(null)
const previewNotSuitConfig = ref<Record<string, number> | null>(null)
const previewSource = ref<'form' | 'wizard'>('form')

async function requestPromptDraft(payload: { form?: unknown; wizard?: unknown }) {
  return window.api.filterAuthoring.buildPrompt({
    ...(toIpcPlain(payload) as Record<string, unknown>),
    mode: 'local'
  })
}

async function buildPrompt(
  payload: { form?: unknown; wizard?: unknown },
  notSuitConfig: Record<string, number> | null = null,
  source: 'form' | 'wizard' = 'form'
) {
  generating.value = true
  try {
    const result = await requestPromptDraft(payload)
    previewSource.value = source
    previewPrompt.value = result.prompt
    previewWarning.value = result.warning
    previewNotSuitConfig.value = notSuitConfig
    previewVisible.value = true
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptGenerateFinished, {
      source,
      mode: 'local',
      warning: Boolean(result.warning)
    })
  } catch (err) {
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptGenerateFailed, {
      source,
      mode: 'local',
      error_code: 'unknown'
    })
    ElMessage.error(err instanceof Error ? err.message : '生成 Prompt 失败')
  } finally {
    generating.value = false
  }
}

function handleBuildFromForm() {
  return buildPrompt({ form: toIpcPlain(props.form) }, null, 'form')
}

async function handlePolish() {
  const draft = previewPrompt.value.trim()
  if (!draft) return
  polishing.value = true
  try {
    const result = await window.api.filterAuthoring.buildPrompt({
      form: toIpcPlain(props.form),
      draft,
      mode: 'llm'
    })
    previewPrompt.value = result.prompt
    previewWarning.value = result.warning
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptPolishFinished, { ok: true })
  } catch (err) {
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptPolishFinished, { ok: false })
    ElMessage.error(err instanceof Error ? err.message : 'AI 润色失败')
  } finally {
    polishing.value = false
  }
}

async function applyPreview() {
  if (previewNotSuitConfig.value) {
    applyFilterRuleFields(props.form, previewNotSuitConfig.value)
  }
  props.form.jobFilterLlmPrompt = previewPrompt.value.trim()
  previewVisible.value = false
  // 与配置页保存同一契约：历史写完再提示。历史抽屉只在挂载时拉一次，
  // fire-and-forget 会让「回填后立刻开历史」看到「暂无记录」。
  await savePromptHistory(props.form.jobFilterLlmPrompt)
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptPreviewApplied, {
    source: previewSource.value
  })
  ElMessage.success('已回填 Prompt')
}

// ---- 向导（独立 Electron 窗口，窗口生命周期用 Promise 表示） ----
const wizardPurpose = ref<'prompt' | 'rule'>('prompt')

async function openWizard(purpose: 'prompt' | 'rule' = 'prompt') {
  wizardPurpose.value = purpose
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptWizardOpened, { purpose })
  try {
    const conditions = await window.api.filterAuthoring.openWizard({
      showCompanyDescription: purpose !== 'rule',
      initialNotSuitConfig: toIpcPlain(pickNotSuitConfig(props.form)) as Record<string, number>,
      // 活跃度沿用配置页当前值（默认 7 = 本月活跃），而不是从「不筛选」开始
      initialActiveRange: Number(props.form.markAsNotActiveSelectedTimeRange) || 0
    })
    if (conditions) handleWizardFinish(conditions as unknown as WizardConditions)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '打开向导失败')
  }
}

function handleWizardFinish(conditions: WizardConditions) {
  if (wizardPurpose.value === 'rule') {
    void fillManualPromptFromWizard(conditions)
    return
  }
  void buildPrompt({ wizard: conditions }, conditions.notSuit ?? null, 'wizard')
}

async function fillManualPromptFromWizard(conditions: WizardConditions) {
  generating.value = true
  try {
    const result = await requestPromptDraft({ wizard: conditions })
    manualRulePrompt.value = result.prompt
    manualNotSuitConfig.value = conditions.notSuit ?? null
    persistManualRulePrompt()
    if (result.warning) ElMessage.warning(result.warning)
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '生成 Prompt 失败')
  } finally {
    generating.value = false
  }
}

// ---- Prompt -> 规则 ----
const ruleLoading = ref(false)
const ruleVisible = ref(false)
const explanationVisible = ref(false)
const ruleFields = ref<Record<string, unknown>>({})
const ruleNotSuitConfig = ref<Record<string, number>>({})
const ruleEntries = ref<
  Array<{
    key: string
    label: string
    value: string
    unavailable?: boolean
    handling: string
    scope: string
  }>
>([])
const ruleErrors = ref<string[]>([])
const ruleReasoning = ref('')
const ruleRowSpans = computed(() => computeRulePreviewRowSpans(ruleEntries.value))

/** 处理方式/标注范围两列：薪资上下限、职位四个字段纵向合并。 */
function ruleSpanMethod({ columnIndex, rowIndex }: { columnIndex: number; rowIndex: number }) {
  if (columnIndex < 2) return [1, 1]
  const span = ruleRowSpans.value[rowIndex] ?? 1
  return span === 0 ? [0, 0] : [span, 1]
}

async function requestRules(prompt: string, notSuitConfig: Record<string, number>) {
  const result = await window.api.filterAuthoring.generateRules({ prompt })
  ruleFields.value = result.fields
  ruleNotSuitConfig.value = notSuitConfig
  ruleEntries.value = describeGeneratedRuleFields(result.fields, notSuitConfig)
  ruleErrors.value = result.errors
  ruleReasoning.value = result.reasoning ?? ''
  ruleVisible.value = true
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.rulesGenerateFinished, {
    field_count: Object.keys(result.fields ?? {}).length,
    error_count: Array.isArray(result.errors) ? result.errors.length : 0,
    has_reasoning: Boolean((result.reasoning ?? '').trim())
  })
}

async function generateRulesForPrompt(
  prompt: string,
  notSuitConfig: Record<string, number> = pickNotSuitConfig(props.form)
) {
  ruleLoading.value = true
  try {
    await requestRules(prompt, notSuitConfig)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('LLM_CONFIG_MISSING')) {
      try {
        await window.electron.ipcRenderer.invoke('llm-config')
        await requestRules(prompt, notSuitConfig)
      } catch {
        report(FILTER_AUTHORING_ANALYTICS_EVENTS.rulesGenerateFailed, {
          error_code: 'llm_config_missing'
        })
        ElMessage.warning('未配置大语言模型，已取消生成')
      }
    } else {
      report(FILTER_AUTHORING_ANALYTICS_EVENTS.rulesGenerateFailed, {
        error_code: classifyRulesGenerateError(err)
      })
      ElMessage.error(message)
    }
  } finally {
    ruleLoading.value = false
  }
}

// ---- 对话框输入 Prompt -> 规则（草稿本地回显） ----
const manualRuleVisible = ref(false)
const manualRulePrompt = ref('')
const manualNotSuitConfig = ref<Record<string, number> | null>(null)

function persistManualRulePrompt() {
  writeFilterRulePromptDraft(manualRulePrompt.value)
}

function openManualRuleDialog() {
  manualRulePrompt.value = readFilterRulePromptDraft()
  manualNotSuitConfig.value = null
  manualRuleVisible.value = true
}

async function generateManualRules() {
  const prompt = manualRulePrompt.value.trim()
  if (!prompt) {
    ElMessage.warning('请先输入 Prompt')
    return
  }
  persistManualRulePrompt()
  // 预览打开时保留输入框：用户取消预览后可以直接改 Prompt 再生成
  await generateRulesForPrompt(prompt, manualNotSuitConfig.value ?? pickNotSuitConfig(props.form))
}

async function applyRules() {
  const applied = applyFilterRuleFields(props.form, {
    ...ruleFields.value,
    ...ruleNotSuitConfig.value
  })
  ruleVisible.value = false
  manualRuleVisible.value = false
  // 同上：先落库再提示，避免紧接着打开正则历史看到空列表
  await saveRegexHistory(props.form)
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.rulesApplied, { field_count: applied.length })
  ElMessage.success(`已应用 ${applied.length} 个字段`)
}

onMounted(() => {
  if (props.section !== 'prompt') manualRulePrompt.value = readFilterRulePromptDraft()
})

defineExpose({
  previewPrompt,
  previewVisible,
  manualRulePrompt,
  manualRuleVisible,
  explanationVisible,
  ruleReasoning,
  openManualRuleDialog,
  generateManualRules
})
</script>

<style scoped>
.prompt-authoring__toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 4px 0;
}

.prompt-preview__footer,
.manual-rule__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rule-preview__unavailable {
  color: var(--el-color-warning);
}

.rule-preview__not-applicable {
  color: var(--el-text-color-placeholder);
}

.rule-preview__footer {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rule-preview__reasoning {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-right: auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: help;
}
</style>
