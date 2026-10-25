<template>
  <div class="prompt-authoring">
    <div class="prompt-authoring__toolbar">
      <template v-if="section !== 'rule'">
        <span font-size-13px>生成方式</span>
        <el-select v-model="form.filterPromptGenerationMode" size="small" w120px>
          <el-option label="本地模板" value="local" />
          <el-option label="LLM 润色" value="llm" />
        </el-select>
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
      生成方式为“本地模板”时不依赖模型；“LLM 润色”只改写措辞，不会增删条件。生成结果确认后才回填。
    </div>
    <div v-if="section !== 'prompt'" font-size-12px class="color-#999" line-height-1.6em>
      从当前 Prompt 或手动输入的 Prompt 生成正则/字符串；应用前会先预览并校验。
    </div>

    <el-dialog v-if="section !== 'rule'" v-model="previewVisible" title="Prompt 预览" width="680px">
      <el-alert v-if="previewWarning" :title="previewWarning" type="warning" :closable="false" />
      <el-input
        v-model="previewPrompt"
        type="textarea"
        :autosize="{ minRows: 8 }"
        mt10px
      />
      <template #footer>
        <el-button @click="previewVisible = false">取消</el-button>
        <el-button type="primary" @click="applyPreview">应用到 Prompt</el-button>
      </template>
    </el-dialog>

    <el-dialog v-if="section !== 'rule'" v-model="wizardVisible" title="Prompt 生成向导" width="720px" @closed="resetWizard">
      <el-steps :active="wizardStep" align-center finish-status="success" mb16px>
        <el-step title="城市与薪资" />
        <el-step title="经验与学历" />
        <el-step title="公司与关键词" />
      </el-steps>

      <div v-if="wizardStep === 0">
        <el-form label-width="90px">
          <el-form-item label="期望城市">
            <el-select
              v-model="wizard.cities"
              multiple
              filterable
              allow-create
              default-first-option
              class="w100%"
              placeholder="可输入城市后回车"
            >
              <el-option v-for="city in cityOptions" :key="city" :label="city" :value="city" />
            </el-select>
          </el-form-item>
          <el-form-item label="薪资">
            <div flex gap8px>
              <el-input-number v-model="wizard.salaryLow" :min="0" :step="1" placeholder="下限" />
              <span>K -</span>
              <el-input-number v-model="wizard.salaryHigh" :min="0" :step="1" placeholder="上限" />
              <span>K</span>
              <el-select v-model="wizard.salaryCalculateWay" w100px>
                <el-option label="月薪" :value="1" />
                <el-option label="年包" :value="2" />
              </el-select>
            </div>
          </el-form-item>
        </el-form>
      </div>

      <div v-else-if="wizardStep === 1">
        <el-form label-width="90px">
          <el-form-item label="工作经验">
            <el-select v-model="wizard.workExp" multiple allow-create filterable class="w100%">
              <el-option v-for="it in workExpOptions" :key="it" :label="it" :value="it" />
            </el-select>
          </el-form-item>
          <el-form-item label="学历">
            <el-select v-model="wizard.degrees" multiple allow-create filterable class="w100%">
              <el-option v-for="it in degreeOptions" :key="it" :label="it" :value="it" />
            </el-select>
          </el-form-item>
        </el-form>
      </div>

      <div v-else>
        <el-form label-width="90px">
          <el-form-item label="期望公司">
            <el-input
              v-model="wizard.companiesText"
              type="textarea"
              :autosize="{ minRows: 2 }"
              placeholder="逗号或换行分隔；留空表示不限公司"
            />
          </el-form-item>
          <el-form-item label="屏蔽公司">
            <el-input
              v-model="wizard.blockCompaniesText"
              type="textarea"
              :autosize="{ minRows: 2 }"
              placeholder="逗号或换行分隔"
            />
          </el-form-item>
          <el-form-item label="职位关键词">
            <el-input v-model="wizard.keywords" placeholder="例如：前端、Vue、TypeScript" />
          </el-form-item>
          <el-form-item label="活跃度">
            <el-select v-model="wizard.activeRange" w180px>
              <el-option label="不限" :value="0" />
              <el-option label="本月活跃及以内" :value="7" />
              <el-option label="2周内活跃及以内" :value="8" />
              <el-option label="本周活跃及以内" :value="9" />
              <el-option label="3日内活跃及以内" :value="10" />
            </el-select>
          </el-form-item>
          <el-form-item label="不符合时">
            <el-select v-model="wizard.markStrategy" w240px>
              <el-option label="在 BOSS 上标记不合适" :value="1" />
              <el-option label="在本地标记，后续跳过" :value="2" />
              <el-option label="仅在本次运行跳过" :value="3" />
            </el-select>
          </el-form-item>
        </el-form>
      </div>

      <template #footer>
        <el-button v-if="wizardStep > 0" @click="wizardStep -= 1">上一步</el-button>
        <el-button v-if="wizardStep < 2" type="primary" @click="nextWizardStep">下一步</el-button>
        <el-button v-else type="primary" :loading="generating" @click="finishWizard"
          >生成草稿</el-button
        >
        <el-button @click="wizardVisible = false">取消</el-button>
      </template>
    </el-dialog>

    <el-dialog
      v-if="section !== 'prompt'"
      v-model="manualRuleVisible"
      title="输入 Prompt 生成正则"
      width="680px"
      @closed="persistManualRulePrompt"
    >
      <div font-size-12px class="color-#999" line-height-1.6em mb8px>
        这里输入的 Prompt 只用于本次生成，不会覆盖职位筛选条件里的 Prompt；草稿会自动保留，下次打开窗口时回显。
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

    <el-dialog v-if="section !== 'prompt'" v-model="ruleVisible" title="生成的正则/字符串预览" width="680px">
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
import { onMounted, reactive, ref } from 'vue'
import { ACTIVE_TIME_RANGE_LABELS } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-rule-generator.mjs'
import { ElMessage } from 'element-plus'
import {
  applyFilterRuleFields,
  readFilterRulePromptDraft,
  savePromptHistory,
  saveRegexHistory,
  toIpcPlain,
  writeFilterRulePromptDraft
} from './filter-assets'

const props = withDefaults(defineProps<{ form: Record<string, any>; section?: 'all' | 'prompt' | 'rule' }>(), { section: 'all' })

const cityOptions = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '南京', '苏州', '西安']
const workExpOptions = ['应届生', '1年以内', '1-3年', '3-5年', '5-10年', '10年以上']
const degreeOptions = ['不限', '大专', '本科', '硕士', '博士']

const generating = ref(false)
const previewVisible = ref(false)
const previewPrompt = ref('')
const previewWarning = ref<string | null>(null)

async function buildPrompt(payload: Record<string, unknown>) {
  generating.value = true
  try {
    const result = await window.api.filterAuthoring.buildPrompt({
      ...toIpcPlain(payload),
      mode: props.form.filterPromptGenerationMode === 'llm' ? 'llm' : 'local'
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

function applyPreview() {
  props.form.jobFilterLlmPrompt = previewPrompt.value.trim()
  previewVisible.value = false
  void savePromptHistory(props.form.jobFilterLlmPrompt)
  ElMessage.success('已回填 Prompt')
}

// ---- 向导 ----
const wizardVisible = ref(false)
const wizardStep = ref(0)
const wizard = reactive({
  cities: [] as string[],
  salaryLow: undefined as number | undefined,
  salaryHigh: undefined as number | undefined,
  salaryCalculateWay: 1,
  workExp: [] as string[],
  degrees: [] as string[],
  companiesText: '',
  blockCompaniesText: '',
  keywords: '',
  activeRange: 0,
  markStrategy: 3
})

function resetWizard() {
  wizardStep.value = 0
}

function openWizard() {
  wizardStep.value = 0
  wizardVisible.value = true
}

function linesOf(value: string) {
  return value
    .split(/[,，\n]/)
    .map((it) => it.trim())
    .filter(Boolean)
}

function wizardHasCondition() {
  return Boolean(
    wizard.cities.length ||
      wizard.salaryLow ||
      wizard.salaryHigh ||
      wizard.workExp.length ||
      wizard.degrees.length ||
      wizard.companiesText.trim() ||
      wizard.blockCompaniesText.trim() ||
      wizard.keywords.trim() ||
      wizard.activeRange
  )
}

function nextWizardStep() {
  wizardStep.value += 1
}

function finishWizard() {
  if (!wizardHasCondition()) {
    ElMessage.warning('请至少填写一个条件')
    return
  }
  wizardVisible.value = false
  void buildPrompt({
    wizard: {
      cities: wizard.cities,
      salaryLow: wizard.salaryLow,
      salaryHigh: wizard.salaryHigh,
      salaryCalculateWay: wizard.salaryCalculateWay,
      workExp: wizard.workExp,
      degrees: wizard.degrees,
      companies: linesOf(wizard.companiesText),
      blockCompanies: linesOf(wizard.blockCompaniesText),
      jobNameRegExp: wizard.keywords.trim(),
      activeRange: wizard.activeRange,
      markNotSuitStrategy: wizard.markStrategy
    },
    mode: 'local'
  })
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
  wizard,
  wizardVisible,
  wizardStep,
  finishWizard,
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
</style>
