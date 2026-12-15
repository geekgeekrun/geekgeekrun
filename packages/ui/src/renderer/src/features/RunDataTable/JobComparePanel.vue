<template>
  <ElDialog :model-value="visible" title="对比岗位" width="min(1120px, 94vw)" append-to-body
    destroy-on-close @update:model-value="emit('update:visible', $event)" @opened="load">
    <div v-loading="loading" class="job-compare">
      <ElAlert v-if="error" :title="error" type="error" :closable="false" />
      <template v-else-if="rows.length">
        <p class="job-compare__hint">显示资料库中当前保存的岗位信息。</p>
        <div class="job-compare__scroll">
          <div class="job-compare__grid" :style="{ '--job-count': rows.length }">
            <article v-for="(row, index) in rows" :key="ids[index]" class="job-compare__card">
              <template v-if="row">
                <h3>{{ display(row.jobName, '未命名岗位') }}</h3>
                <p class="job-compare__company">{{ display(row.companyBrandName || row.companyName, '公司未提供') }}</p>
                <strong class="job-compare__salary">{{ formatSalary(row) || '薪资未提供' }}</strong>
                <dl class="job-compare__facts">
                  <div><dt>工作地点</dt><dd>{{ display(row.address) }}</dd></div>
                  <div><dt>工作经验</dt><dd>{{ display(row.experienceName) }}</dd></div>
                  <div><dt>学历要求</dt><dd>{{ display(row.degreeName) }}</dd></div>
                  <div><dt>求职类型</dt><dd>{{ display(row.jobNatureName) }}</dd></div>
                  <div><dt>公司行业</dt><dd>{{ display(row.companyIndustryName) }}</dd></div>
                  <div><dt>公司规模</dt><dd>{{ companySize(row) }}</dd></div>
                  <div><dt>招聘者活跃</dt><dd>{{ display(row.bossActiveStatus) }}</dd></div>
                  <div><dt>上次岗位状态</dt><dd>{{ jobStatus(row.hireStatus) }}</dd></div>
                </dl>
                <details class="job-compare__description">
                  <summary>职位描述</summary>
                  <p>{{ display(row.description) }}</p>
                </details>
              </template>
              <template v-else>
                <h3>资料库中未找到</h3>
                <p class="job-compare__company">请刷新列表后重新选择。</p>
              </template>
            </article>
          </div>
        </div>
      </template>
    </div>
  </ElDialog>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { ElAlert, ElDialog } from 'element-plus'
import { alignComparedJobs } from '../../../../common/job-compare.mjs'
import { hireStatusOptions } from '../../../../common/run-data'
import { formatSalary, ipcErrorMessage } from './format'
import type { RunDataRow } from './types'

const props = defineProps<{ visible: boolean; ids: string[] }>()
const emit = defineEmits<{ 'update:visible': [value: boolean] }>()
const rows = ref<(RunDataRow | null)[]>([]), loading = ref(false), error = ref('')
let request = 0
watch(() => props.visible, () => {
  request++
  rows.value = []
  loading.value = false
  error.value = ''
})
onBeforeUnmount(() => { request++ })

async function load() {
  const current = ++request, ids = [...props.ids]
  loading.value = true
  error.value = ''
  try {
    const result = await electron.ipcRenderer.invoke('run-data-query-all', {
      dataset: 'jobLibrary', filters: [{ field: 'encryptJobId', op: 'in', value: ids }]
    })
    if (current !== request || !props.visible) return
    rows.value = alignComparedJobs(ids, result?.data)
  } catch (err) {
    if (current === request && props.visible) error.value = `读取岗位失败：${ipcErrorMessage(err)}`
  } finally {
    if (current === request) loading.value = false
  }
}

function display(value: unknown, fallback = '未提供') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}
function companySize(row: RunDataRow) {
  const low = row.companyScaleLow, high = row.companyScaleHigh
  if (low != null && high != null) return `${low}-${high}人`
  if (low != null) return `${low}人以上`
  if (high != null) return `${high}人以下`
  return '未提供'
}
function jobStatus(value: unknown) {
  if (value == null) return '未检查'
  return hireStatusOptions.find(item => item.value != null && String(item.value) === String(value))?.label || '状态未知'
}
</script>

<style scoped>
.job-compare { min-height: 120px; }
.job-compare__hint { margin: 0 0 14px; color: var(--el-text-color-secondary); font-size: 13px; }
.job-compare__scroll { overflow-x: auto; padding-bottom: 8px; }
.job-compare__grid { display: grid; grid-template-columns: repeat(var(--job-count), minmax(230px, 1fr)); gap: 12px; }
.job-compare__card { min-width: 0; padding: 18px; border: 1px solid var(--el-border-color-lighter); border-radius: 8px; }
.job-compare__card h3 { margin: 0; font-size: 16px; line-height: 1.5; overflow-wrap: anywhere; }
.job-compare__company { margin: 6px 0 12px; color: var(--el-text-color-secondary); line-height: 1.5; overflow-wrap: anywhere; }
.job-compare__salary { display: block; color: var(--el-color-primary); font-size: 16px; overflow-wrap: anywhere; }
.job-compare__facts { display: grid; gap: 10px; margin: 18px 0; font-size: 13px; }
.job-compare__facts div { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 8px; }
.job-compare__facts dt { color: var(--el-text-color-secondary); }
.job-compare__facts dd { margin: 0; overflow-wrap: anywhere; }
.job-compare__description { border-top: 1px solid var(--el-border-color-lighter); padding-top: 12px; font-size: 13px; }
.job-compare__description summary { cursor: pointer; color: var(--el-color-primary); }
.job-compare__description p { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.7; }
</style>
