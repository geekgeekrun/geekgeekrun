<template>
  <div class="prompt-authoring">
    <div class="prompt-authoring__toolbar">
      <template v-if="section !== 'rule'">
        <el-button size="small" :loading="generating" @click="handleBuildFromForm"
          >从当前正则生成 Prompt</el-button
        >
        <el-button size="small" :loading="generating" @click="openWizard"
          >用向导生成 Prompt</el-button
        >
      </template>
      <template v-if="section !== 'prompt'">
        <el-button size="small" type="primary" :loading="ruleLoading" @click="handleGenerateRules"
          >从 Prompt 生成正则</el-button
        >
        <el-button size="small" :loading="ruleLoading" @click="openManualRuleDialog"
          >手动输入 Prompt 生成正则</el-button
        >
      </template>
    </div>
    <div v-if="section !== 'rule'" font-size-12px class="color-#999" line-height-1.6em>
      本地模板生成不依赖模型；需要更自然的措辞时，可在预览中点「AI 润色」——它只改写措辞，不会增删条件。生成结果确认后才回填。
    </div>
    <div v-if="section !== 'prompt'" font-size-12px class="color-#999" line-height-1.6em>
      从当前 Prompt 或手动输入的 Prompt 生成正则/字符串；应用前会先预览并校验。
    </div>

    <el-dialog v-if="section !== 'rule'" v-model="previewVisible" title="Prompt 预览" width="680px">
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

    <PromptWizardDialog
      v-if="section !== 'rule'"
      v-model="wizardVisible"
      @finish="handleWizardFinish"
    />

    <el-dialog
      v-if="section !== 'prompt'"
      v-model="manualRuleVisible"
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
        placeholder="直接输入要转换为正则/字符串的 Prompt，例如：北京/上海的前端岗位，3-5 年经验，本科及以上，排除外包公司。"
        @input="persistManualRulePrompt"
      />
      <template #footer>
        <el-button @click="manualRuleVisible = false">取消</el-button>
        <el-button type="primary" :loading="ruleLoading" @click="generateManualRules"
          >生成规则</el-button
        >
      </template>
    </el-dialog>

    <el-dialog
      v-if="section !== 'prompt'"
      v-model="ruleVisible"
      title="生成的正则/字符串预览"
      width="680px"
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
      <el-table v-else :data="ruleEntries" size="small" mt10px>
        <el-table-column prop="label" label="字段" width="160" />
        <el-table-column prop="value" label="生成内容" />
      </el-table>
      <template #footer>
        <el-button @click="ruleVisible = false">取消</el-button>
        <el-button type="primary" :disabled="!ruleEntries.length" @click="applyRules"
          >应用到表单</el-button
        >
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { ACTIVE_TIME_RANGE_LABELS } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import { ElMessage } from 'element-plus'
import PromptWizardDialog, { type WizardConditions } from './PromptWizardDialog.vue'
import {
  applyFilterRuleFields,
  readFilterRulePromptDraft,
  savePromptHistory,
  saveRegexHistory,
  toIpcPlain,
  writeFilterRulePromptDraft
} from './filter-assets'

const props = withDefaults(
  defineProps<{ form: Record<string, any>; section?: 'all' | 'prompt' | 'rule' }>(),
  { section: 'all' }
)

const generating = ref(false)
const polishing = ref(false)
const previewVisible = ref(false)
const previewPrompt = ref('')
const previewWarning = ref<string | null>(null)

async function buildPrompt(payload: { form?: unknown; wizard?: unknown }) {
  generating.value = true
  try {
    const result = await window.api.filterAuthoring.buildPrompt({
      ...(toIpcPlain(payload) as Record<string, unknown>),
      mode: 'local'
    })
    previewPrompt.value = result.prompt
    previewWarning.value = result.warning
    previewVisible.value = true
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '生成 Prompt 失败')
  } finally {
    generating.value = false
  }
}

function handleBuildFromForm() {
  return buildPrompt({ form: toIpcPlain(props.form) })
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
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : 'AI 润色失败')
  } finally {
    polishing.value = false
  }
}

function applyPreview() {
  props.form.jobFilterLlmPrompt = previewPrompt.value.trim()
  previewVisible.value = false
  void savePromptHistory(props.form.jobFilterLlmPrompt)
  ElMessage.success('已回填 Prompt')
}

// ---- 向导 ----
const wizardVisible = ref(false)

function openWizard() {
  wizardVisible.value = true
}

function handleWizardFinish(conditions: WizardConditions) {
  void buildPrompt({ wizard: conditions })
}

// ---- Prompt -> 规则 ----
const ruleLoading = ref(false)
const ruleVisible = ref(false)
const ruleFields = ref<Record<string, unknown>>({})
const ruleEntries = ref<Array<{ key: string; label: string; value: string }>>([])
const ruleErrors = ref<string[]>([])

const RULE_LABELS: Record<string, string> = {
  expectCompanies: '期望投递公司',
  blockCompanyNameRegExpStr: '不希望投递公司正则',
  expectCityList: '工作地',
  expectSalaryLow: '薪资下限',
  expectSalaryHigh: '薪资上限',
  expectSalaryCalculateWay: '薪资计算方式',
  expectWorkExpList: '工作经验',
  jobDetailRegExpMatchLogic: '职位详情正则匹配逻辑',
  expectJobNameRegExpStr: '职位名称正则',
  expectJobTypeRegExpStr: '职位类型正则',
  expectJobDescRegExpStr: '职位描述正则',
  markAsNotActiveSelectedTimeRange: '不活跃时间'
}

function describeRules(fields: Record<string, unknown>) {
  return Object.entries(fields).map(([key, value]) => {
    let display: string
    if (value === null || value === undefined || value === '') {
      display = '未设置'
    } else if (Array.isArray(value)) {
      display = value.length ? value.join('、') : '未设置'
    } else if (key === 'expectSalaryCalculateWay') {
      display = Number(value) === 2 ? '年包' : '月薪'
    } else if (key === 'jobDetailRegExpMatchLogic') {
      display = Number(value) === 2 ? '任一匹配' : '全部匹配'
    } else if (key === 'markAsNotActiveSelectedTimeRange') {
      display = ACTIVE_TIME_RANGE_LABELS[Number(value)] ?? String(value)
    } else {
      display = String(value)
    }
    return { key, label: RULE_LABELS[key] ?? key, value: display }
  })
}

async function requestRules(prompt: string) {
  const result = await window.api.filterAuthoring.generateRules({ prompt })
  ruleFields.value = result.fields
  ruleEntries.value = describeRules(result.fields)
  ruleErrors.value = result.errors
  ruleVisible.value = true
}

async function generateRulesForPrompt(prompt: string, closeManual = false) {
  ruleLoading.value = true
  try {
    await requestRules(prompt)
    if (closeManual) manualRuleVisible.value = false
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('LLM_CONFIG_MISSING')) {
      try {
        await window.electron.ipcRenderer.invoke('llm-config')
        await requestRules(prompt)
        if (closeManual) manualRuleVisible.value = false
      } catch {
        ElMessage.warning('未配置大语言模型，已取消生成')
      }
    } else {
      ElMessage.error(message)
    }
  } finally {
    ruleLoading.value = false
  }
}

async function handleGenerateRules() {
  const prompt = String(props.form.jobFilterLlmPrompt ?? '').trim()
  if (!prompt) {
    ElMessage.warning('请先填写或生成 Prompt')
    return
  }
  await generateRulesForPrompt(prompt)
}

// ---- 手动输入 Prompt -> 规则（草稿本地回显） ----
const manualRuleVisible = ref(false)
const manualRulePrompt = ref('')

function persistManualRulePrompt() {
  writeFilterRulePromptDraft(manualRulePrompt.value)
}

function openManualRuleDialog() {
  manualRulePrompt.value = readFilterRulePromptDraft()
  manualRuleVisible.value = true
}

async function generateManualRules() {
  const prompt = manualRulePrompt.value.trim()
  if (!prompt) {
    ElMessage.warning('请先输入 Prompt')
    return
  }
  persistManualRulePrompt()
  await generateRulesForPrompt(prompt, true)
}

function applyRules() {
  const applied = applyFilterRuleFields(props.form, ruleFields.value)
  ruleVisible.value = false
  void saveRegexHistory(props.form)
  ElMessage.success(`已应用 ${applied.length} 个字段`)
}

onMounted(() => {
  if (props.section !== 'prompt') manualRulePrompt.value = readFilterRulePromptDraft()
})

defineExpose({
  wizardVisible,
  previewPrompt,
  previewVisible,
  manualRulePrompt,
  manualRuleVisible,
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

.prompt-preview__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
