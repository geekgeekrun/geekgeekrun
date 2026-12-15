<template>
  <ElDrawer :model-value="visible" title="岗位市场摘要与提示词" size="min(920px, 95vw)" append-to-body
    destroy-on-close @update:model-value="emit('update:visible', $event)" @opened="load">
    <div v-loading="loading" class="job-summary">
      <p class="job-summary__hint">基于打开摘要时的搜索与过滤结果，在本地分析已保存的岗位与 JD；同一岗位只计一次，不受表格分页影响。不会读取本地简历文件，也不会捏造个人匹配分。</p>

      <div class="job-summary__toolbar">
        <ElInput
          v-model="companyFilterInput"
          size="small"
          clearable
          class="job-summary__company-input"
          placeholder="可选：按公司名本地过滤（逗号/顿号分隔，如 字节跳动,阿里巴巴）"
          @keydown.enter="applyCompanyFilter"
          @clear="applyCompanyFilter"
        />
        <ElButton size="small" @click="applyCompanyFilter">应用公司过滤</ElButton>
        <div class="job-summary__actions">
          <ElButton size="small" type="primary" :disabled="!summary?.sampledJobs" @click="copyPrompt">
            复制求职优化提示词
          </ElButton>
          <ElButton size="small" :disabled="!summary?.sampledJobs" @click="copyMarkdown">
            复制 Markdown 摘要
          </ElButton>
          <ElButton size="small" :disabled="!summary?.sampledJobs" @click="exportMarkdown">
            导出报告 (.md)
          </ElButton>
        </div>
      </div>

      <ElAlert v-if="error" :title="error" type="error" :closable="false" class="mt12px" />
      <template v-if="summary">
        <div class="job-summary__cards">
          <div><span>筛选岗位</span><strong>{{ summary.totalJobs }}</strong></div>
          <div><span>分析样本</span><strong>{{ summary.sampledJobs }}</strong></div>
          <div><span>有 JD</span><strong>{{ summary.withDescription }}</strong></div>
          <div><span>缺少 JD</span><strong>{{ summary.missingDescription }}</strong></div>
        </div>
        <ElAlert v-if="summary.totalJobs > summary.sampledJobs" type="warning" :closable="false"
          :title="`结果超过 ${summary.sampleLimit} 个岗位，仅分析首次入库时间最近的 ${summary.sampledJobs} 个（日期未知的排后）；以下占比仅代表该样本。`" />
        <p class="job-summary__hint">
          样本来源：采集 {{ summary.origins.capture }} · 导入 {{ summary.origins.import }} · 历史存量 {{ summary.origins.legacy }}。<br />
          首次入库：{{ summary.firstSeenFrom ? `${formatDbDate(summary.firstSeenFrom)} 至 ${formatDbDate(summary.firstSeenTo)}` : '暂无已知日期' }}；
          {{ summary.unknownFirstSeen }} 个岗位日期未知。此日期表示进入本地资料库的时间。
          <span v-if="summary.truncatedDescriptions">{{ summary.truncatedDescriptions }} 份 JD 仅分析前 50,000 字。</span>
          <span v-if="appliedCompanyFilter"><br />公司范围：{{ appliedCompanyFilter }}（不区分大小写的公司名子串匹配，纯本地筛选）。</span>
        </p>

        <ElEmpty v-if="!summary.sampledJobs" description="当前条件下没有岗位，可调整筛选或清空公司过滤后重试" />
        <template v-else>
          <section class="job-summary__section">
            <h3>薪资概览</h3>
            <p class="job-summary__hint">{{ salaryStatsLine }}</p>
            <div v-if="summary.salaryStats.monthlyCount > 0" class="job-summary__cards job-summary__cards--salary">
              <div><span>月薪下限中位数</span><strong>{{ summary.salaryStats.medianLowK }}K</strong></div>
              <div><span>下限 P25–P75</span><strong>{{ summary.salaryStats.p25LowK }}–{{ summary.salaryStats.p75LowK }}K</strong></div>
              <div><span>月薪上限中位数</span><strong>{{ summary.salaryStats.medianHighK }}K</strong></div>
              <div><span>中位均薪</span><strong>{{ summary.salaryStats.medianMidK }}K</strong></div>
            </div>
          </section>

          <details class="job-summary__prompt-box">
            <summary>查看求职材料优化提示词（可一键复制粘贴到任意大模型）</summary>
            <pre class="job-summary__prompt-pre">{{ promptText }}</pre>
          </details>

          <section v-for="section in visibleSections" :key="section.key" class="job-summary__section">
            <h3>{{ section.title }}</h3>
            <p class="job-summary__hint">{{ section.hint }}</p>
            <div v-if="summary[section.key].length" class="job-summary__terms">
              <div v-for="item in summary[section.key]" :key="item.term" class="job-summary__term">
                <span>{{ item.term }}</span><b>{{ item.jobs }} 岗位 · {{ item.percent }}%</b>
                <div class="job-summary__bar"><i :style="{ width: `${Math.min(100, item.percent)}%` }" /></div>
              </div>
            </div>
            <p v-else class="job-summary__hint">暂无可识别数据</p>
          </section>
          <p class="job-summary__hint">
            技能与 JD 高频词占比的分母为 {{ summary.withDescription }} 个有 JD 的岗位，其余维度占比分母为 {{ summary.sampledJobs }} 个唯一样本岗位。词语出现多次仍只计一个岗位；提及某技能不代表必需或熟练程度。摘要仅反映保存的样本。
          </p>
        </template>
      </template>
    </div>
  </ElDrawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import dayjs from 'dayjs'
import { ElAlert, ElButton, ElDrawer, ElEmpty, ElInput } from 'element-plus'
import { toast } from '@renderer/features/Toast'
import type { RunDataQuery } from '../../../../common/run-data'
import type { JobSummary } from '../../../../common/job-summary'
import {
  buildJobOptimizationPrompt,
  formatJobSummaryMarkdown,
  formatSalaryStatsLine
} from '../../../../common/job-summary-report.mjs'
import { formatDbDate, ipcErrorMessage, toPlain } from './format'

const props = defineProps<{ visible: boolean; query: RunDataQuery }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const loading = ref(false), error = ref(''), summary = ref<JobSummary | null>(null)
const companyFilterInput = ref(''), appliedCompanyFilter = ref('')

type SummaryListKey =
  | 'skills'
  | 'importedSkills'
  | 'terms'
  | 'salaryRanges'
  | 'experience'
  | 'degrees'
  | 'districts'
  | 'companies'
  | 'companyScales'
  | 'companyStages'
  | 'companyIndustries'
  | 'bossActiveStatuses'

const sections: { key: SummaryListKey; title: string; hint: string; hideWhenEmpty?: boolean }[] = [
  { key: 'skills', title: '技能提及 Top 20', hint: '按内置技能词表匹配 JD，合并常见别名。词表覆盖有限，未命中不代表岗位没有技能要求。' },
  { key: 'importedSkills', title: '导入技能标签 Top 20', hint: '来自离线导入的职位技能/标签字段（含未抓 JD 的列表岗位）。', hideWhenEmpty: true },
  { key: 'terms', title: 'JD 高频词 Top 20', hint: '中文分词与英文词语统计，已去除常见招聘套话、BOSS 页面噪音词和已识别的技能名称。' },
  { key: 'salaryRanges', title: '常见薪资区间 Top 15', hint: '按原始薪资文本统计，不换算日薪或时薪。' },
  { key: 'experience', title: '经验要求分布', hint: '按岗位保存的经验要求字段统计。' },
  { key: 'degrees', title: '学历要求分布', hint: '按岗位保存的学历要求字段统计。' },
  { key: 'districts', title: '地区分布 Top 12', hint: '从工作地址中提取行政区或商圈首段。' },
  { key: 'companies', title: '高频招聘公司 Top 15', hint: '按公司名称统计样本岗位数。' },
  { key: 'bossActiveStatuses', title: '招聘者活跃状态', hint: '统计已记录的招聘者最近活跃状态（含离线导入的活跃字段）。', hideWhenEmpty: true },
  { key: 'companyScales', title: '公司规模分布', hint: '按已保存的公司人数规模统计。', hideWhenEmpty: true },
  { key: 'companyStages', title: '融资阶段分布', hint: '按已保存的公司融资阶段统计。', hideWhenEmpty: true },
  { key: 'companyIndustries', title: '所属行业分布', hint: '按已保存的公司行业统计。', hideWhenEmpty: true }
]

const visibleSections = computed(() =>
  sections.filter((section) => !section.hideWhenEmpty || (summary.value?.[section.key]?.length ?? 0) > 0)
)
const reportContext = computed(() => ({
  keyword: props.query?.keyword || '',
  companyFilter: appliedCompanyFilter.value
}))
const salaryStatsLine = computed(() => (summary.value ? formatSalaryStatsLine(summary.value.salaryStats) : ''))
const markdownText = computed(() => (summary.value ? formatJobSummaryMarkdown(summary.value, reportContext.value) : ''))
const promptText = computed(() => (summary.value ? buildJobOptimizationPrompt(summary.value, reportContext.value) : ''))

let request = 0
watch(() => props.visible, () => {
  request++
  summary.value = null
  error.value = ''
  loading.value = false
  companyFilterInput.value = ''
  appliedCompanyFilter.value = ''
})

function buildScopedQuery(): RunDataQuery {
  const base = toPlain(props.query)
  const company = appliedCompanyFilter.value.trim()
  if (!company) return base
  return {
    ...base,
    filters: [...(base.filters ?? []), { field: 'companyName', op: 'containsAny', value: company }]
  }
}

async function applyCompanyFilter() {
  appliedCompanyFilter.value = companyFilterInput.value.trim()
  await load()
}

async function load() {
  const id = ++request
  loading.value = true
  error.value = ''
  summary.value = null
  try {
    const result = await electron.ipcRenderer.invoke('run-data-job-summary', buildScopedQuery())
    if (id === request) summary.value = result.data
  } catch (err) {
    if (id === request) error.value = `摘要生成失败：${ipcErrorMessage(err)}`
  } finally {
    if (id === request) loading.value = false
  }
}

async function copyPrompt() {
  if (!promptText.value) return
  try {
    await navigator.clipboard.writeText(promptText.value)
    toast.success('已复制求职材料优化提示词')
  } catch (err) {
    toast.error(`复制失败：${ipcErrorMessage(err)}`)
  }
}

async function copyMarkdown() {
  if (!markdownText.value) return
  try {
    await navigator.clipboard.writeText(markdownText.value)
    toast.success('已复制 Markdown 岗位市场摘要')
  } catch (err) {
    toast.error(`复制失败：${ipcErrorMessage(err)}`)
  }
}

async function exportMarkdown() {
  if (!markdownText.value) return
  const content = `${markdownText.value}\n\n---\n\n## 求职材料优化提示词\n\n\`\`\`text\n${promptText.value}\n\`\`\`\n`
  try {
    const res = (await electron.ipcRenderer.invoke('save-file-with-dialog', {
      defaultPath: `岗位市场摘要-${dayjs().format('YYYYMMDD-HHmmss')}.md`,
      filters: [{ name: 'Markdown (.md)', extensions: ['md'] }],
      content
    })) as { canceled?: boolean; filePath?: string }
    if (!res?.canceled) toast.success('已导出岗位市场摘要报告')
  } catch (err) {
    toast.error(`导出失败：${ipcErrorMessage(err)}`)
  }
}
</script>

<style scoped>
.job-summary { min-height: 180px; }
.job-summary__hint { font-size: 12px; line-height: 1.8; color: var(--el-text-color-secondary); }
.job-summary__toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
.job-summary__company-input { flex: 1 1 260px; min-width: 220px; }
.job-summary__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.job-summary__cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 16px 0; }
.job-summary__cards > div { padding: 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; }
.job-summary__cards span { display: block; font-size: 12px; color: var(--el-text-color-secondary); }
.job-summary__cards strong { display: block; margin-top: 4px; font-size: 22px; }
.job-summary__cards--salary strong { font-size: 18px; color: var(--el-color-primary); }
.job-summary__prompt-box { margin: 16px 0; padding: 12px 14px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; font-size: 13px; }
.job-summary__prompt-box summary { cursor: pointer; color: var(--el-color-primary); font-weight: 500; }
.job-summary__prompt-pre { margin: 12px 0 0; padding: 12px; background: var(--el-fill-color-light); border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.6; max-height: 300px; overflow: auto; }
.job-summary__section { margin: 24px 0; }
.job-summary__section h3 { font-size: 16px; margin-bottom: 4px; }
.job-summary__terms { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 24px; }
.job-summary__term { display: grid; grid-template-columns: 1fr auto; gap: 6px; font-size: 13px; }
.job-summary__term > span { overflow-wrap: anywhere; }
.job-summary__term b { font-weight: normal; color: var(--el-text-color-secondary); }
.job-summary__bar { grid-column: 1 / -1; height: 4px; background: var(--el-fill-color); border-radius: 4px; overflow: hidden; }
.job-summary__bar i { display: block; height: 100%; background: var(--el-color-primary); }
@media (max-width: 600px) {
  .job-summary__cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .job-summary__terms { grid-template-columns: 1fr; }
}
</style>
