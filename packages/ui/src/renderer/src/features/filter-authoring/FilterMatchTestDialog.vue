<template>
  <el-dialog
    v-model="visible"
    title="职位匹配测试"
    width="900px"
    top="4vh"
    @opened="handleOpened"
  >
    <el-alert type="info" :closable="false" mb10px>
      只读测试：不写数据库、不启动浏览器、不标记 BOSS。正则测试完全本地执行；AI 测试会消耗模型额度。
    </el-alert>

    <div flex gap8px items-center mb8px>
      <el-radio-group v-model="source" size="small" @change="handleSourceChange">
        <el-radio-button label="preset">预置职位</el-radio-button>
        <el-radio-button label="library">已抓取职位</el-radio-button>
      </el-radio-group>
      <span font-size-12px class="color-#999">已选 {{ selectedJobs.length }} 个</span>
      <el-button size="small" type="primary" :loading="running" @click="runRegexTest"
        >正则测试</el-button
      >
      <el-button size="small" :loading="runningAi" @click="runAiTest">AI 测试（需确认）</el-button>
    </div>

    <el-table
      v-if="source === 'preset'"
      :data="presetJobs"
      size="small"
      max-height="300"
      row-key="encryptJobId"
      @selection-change="onSelectionChange"
    >
      <el-table-column type="selection" width="42" />
      <el-table-column prop="companyName" label="公司" />
      <el-table-column prop="jobName" label="职位" />
      <el-table-column prop="cityName" label="城市" width="80" />
      <el-table-column prop="salaryDesc" label="薪资" width="100" />
      <el-table-column prop="jobExperience" label="经验" width="90" />
      <el-table-column prop="activeTimeDesc" label="活跃度" width="100" />
    </el-table>

    <el-table
      v-else
      v-loading="loadingLibrary"
      :data="libraryJobs"
      size="small"
      max-height="300"
      row-key="encryptJobId"
      @selection-change="onSelectionChange"
    >
      <el-table-column type="selection" width="42" />
      <el-table-column prop="companyName" label="公司" />
      <el-table-column prop="jobName" label="职位" />
      <el-table-column prop="positionName" label="类型" />
      <el-table-column prop="experienceName" label="经验" width="90" />
      <el-table-column prop="degreeName" label="学历" width="80" />
      <el-table-column label="薪资" width="110">
        <template #default="{ row }">
          {{ row.salaryLow ?? '?' }}-{{ row.salaryHigh ?? '?' }}K
        </template>
      </el-table-column>
      <el-table-column prop="description" label="描述" show-overflow-tooltip />
    </el-table>

    <div v-if="results.length" mt14px>
      <div font-size-14px mb6px>测试结果</div>
      <el-table :data="results" size="small" max-height="320">
        <el-table-column label="公司/职位" min-width="180">
          <template #default="{ row }">
            {{ row.job.companyName || row.job.brandName }} · {{ row.job.jobName }}
          </template>
        </el-table-column>
        <el-table-column label="结果" width="100">
          <template #default="{ row }">
            <el-tag v-if="row.result.status === 'unknown'" type="info">不确定</el-tag>
            <el-tag v-else :type="row.result.matched ? 'success' : 'danger'">
              {{ row.result.matched ? '匹配' : '不匹配' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="原因" min-width="260">
          <template #default="{ row }">
            <el-tag
              v-for="reason in row.result.reasons"
              :key="reason.code + reason.detail"
              type="warning"
              size="small"
              mr4px
              mb2px
            >
              {{ reason.label }}{{ reason.detail ? `：${reason.detail}` : '' }}
            </el-tag>
            <el-tag
              v-for="skip in row.result.skipped || []"
              :key="skip.code"
              type="info"
              size="small"
              mr4px
            >
              {{ skip.label }}
            </el-tag>
            <span v-if="row.result.reason" font-size-12px class="color-#999">{{ row.result.reason }}</span>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <template #footer>
      <el-button @click="visible = false">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getDaemonClient } from '../daemon-client'
import { PRESET_TEST_JOBS } from './preset-jobs'
import { toIpcPlain } from './filter-assets'

interface MatchResult {
  job: Record<string, any>
  result: {
    matched: boolean
    status?: 'match' | 'mismatch' | 'unknown'
    reason?: string
    reasonType?: string
    reasons: Array<{ code: string; label: string; detail: string }>
    skipped?: Array<{ code: string; label: string }>
  }
}

const props = defineProps<{ form: Record<string, any> }>()
const visible = defineModel<boolean>({ required: true })

const source = ref<'preset' | 'library'>('preset')
const presetJobs = PRESET_TEST_JOBS
const libraryJobs = ref<Array<Record<string, any>>>([])
const selectedJobs = ref<Array<Record<string, any>>>([])
const results = ref<MatchResult[]>([])
const loadingLibrary = ref(false)
const running = ref(false)
const runningAi = ref(false)

function onSelectionChange(rows: Array<Record<string, any>>) {
  selectedJobs.value = rows
  results.value = []
}

function handleSourceChange() {
  selectedJobs.value = []
  results.value = []
  if (source.value === 'library') void loadLibrary()
}

async function loadLibrary() {
  loadingLibrary.value = true
  try {
    const client = await getDaemonClient()
    const res = await client.queryRecords('jobLibrary', { pageNo: 1, pageSize: 50 })
    libraryJobs.value = res.data.map((it) => ({
      ...it,
      companyName: it.companyName ?? it.brandName,
      postDescription: it.description
    }))
  } catch (err) {
    ElMessage.warning(err instanceof Error ? err.message : '读取岗位库失败')
  } finally {
    loadingLibrary.value = false
  }
}

async function handleOpened() {
  results.value = []
  selectedJobs.value = []
  if (source.value === 'library') await loadLibrary()
}

async function runRegexTest() {
  if (!selectedJobs.value.length) {
    ElMessage.warning('请先选择至少一个职位')
    return
  }
  running.value = true
  try {
    results.value = await window.api.filterAuthoring.evaluate({
      config: toIpcPlain(props.form),
      jobs: toIpcPlain(selectedJobs.value),
      skipMissingFields: source.value === 'library'
    })
  } catch (err) {
    ElMessage.error(err instanceof Error ? err.message : '测试失败')
  } finally {
    running.value = false
  }
}

async function runAiTest() {
  if (!selectedJobs.value.length) {
    ElMessage.warning('请先选择至少一个职位')
    return
  }
  const prompt = String(props.form.jobFilterLlmPrompt ?? '').trim()
  if (!prompt) {
    ElMessage.warning('请先填写 Prompt')
    return
  }
  try {
    await ElMessageBox.confirm(
      'AI 测试会调用大语言模型，可能消耗模型额度。确认继续？',
      'AI 测试确认',
      { type: 'warning', confirmButtonText: '继续测试', cancelButtonText: '取消' }
    )
  } catch {
    return
  }
  runningAi.value = true
  try {
    results.value = await window.api.filterAuthoring.evaluateAi({
      config: toIpcPlain(props.form),
      jobs: toIpcPlain(selectedJobs.value),
      prompt
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('LLM_CONFIG_MISSING')) {
      try {
        await window.electron.ipcRenderer.invoke('llm-config')
      } catch {
        // 用户取消配置
      }
      ElMessage.warning('请配置大语言模型后重试 AI 测试')
    } else {
      ElMessage.error(message)
    }
  } finally {
    runningAi.value = false
  }
}



defineExpose({ selectedJobs, results, source, runRegexTest, runAiTest })
</script>
