<template>
  <div class="page-wrap flex flex-col of-hidden">
    <div v-loading="isTableLoading" class="flex-1 of-hidden">
      <div ref="tableContainerEl" class="h-100% of-hidden">
        <ElTable
          ref="tableRef"
          :max-height="tableMaxHeight"
          :data="tableData"
          :row-key="getRowKey"
          size="small"
          table-layout="auto"
          highlight-current-row
        >
          <ElTableColumn prop="companyName" label="公司" />
          <ElTableColumn prop="jobName" label="职位名称" />
          <ElTableColumn prop="positionName" label="职位分类" />
          <ElTableColumn
            prop="date"
            label="标记时间"
            :formatter="
              (_row, _col, val) => transformUtcDateToLocalDate(val).format('YYYY-MM-DD HH:mm:ss')
            "
          />
          <ElTableColumn prop="bossName" label="BOSS" width="64" />
          <ElTableColumn prop="notSuitReasons" label="不合适原因" width="260">
            <template #default="{ row }">
              <div class="reason-list">
                <ElTooltip
                  v-if="row.matchMethod === JobMatchMethod.AI"
                  placement="top"
                  :show-after="200"
                >
                  <template #content>
                    <div
                      style="
                        max-width: 420px;
                        white-space: pre-wrap;
                        line-height: 1.6;
                        font-size: 12px;
                      "
                      >{{ aiInsightText(row) }}</div
                    >
                  </template>
                  <ElTag size="small" type="success" class="reason-tag">AI见解</ElTag>
                </ElTooltip>
                <ElTag
                  v-for="reason in getRowReasons(row)"
                  :key="reason"
                  size="small"
                  :type="reason === row.markReason ? 'primary' : 'info'"
                  class="reason-tag"
                >
                  {{ markReasonTopicMap[reason] ?? `未知原因(${reason})` }}
                </ElTag>
              </div>
              <pre v-if="formatMarkReason(row)" class="m-0 of-auto reason-detail">{{
                formatMarkReason(row)
              }}</pre>
            </template>
          </ElTableColumn>
          <ElTableColumn label="筛选条件" width="100">
            <template #default="{ row }">
              <ElButton
                link
                type="primary"
                size="small"
                :disabled="!row.filterConditionContent"
                @click="openFilterCondition(row)"
                >查看</ElButton
              >
            </template>
          </ElTableColumn>
          <ElTableColumn prop="experienceName" label="工作经验" />
          <ElTableColumn
            label="薪资"
            :formatter="
              (row, _col, _val) =>
                `${row.salaryLow}-${row.salaryHigh}k` +
                (row.salaryMonth ? `* ${row.salaryMonth}薪` : '')
            "
          />
          <ElTableColumn label="职位信息" fixed="right" :width="120">
            <template #default="{ row }">
              <ElButton
                link
                type="primary"
                size="small"
                @click="handleViewJobSnapshotButtonClick(row)"
                >快照</ElButton
              >
              <ElButton
                link
                type="primary"
                size="small"
                @click="handleViewJobOnlineButtonClick(row.encryptJobId)"
                >线上</ElButton
              >
            </template>
          </ElTableColumn>
        </ElTable>
      </div>
    </div>
    <div class="flex flex-0 flex-justify-between pt10px pb10px">
      <div class="w100px">
        <el-button
          :loading="isTableLoading"
          size="small"
          @click="
            () => {
              gtagRenderer('mansr_refresh_clicked')
              getMarkAsNotSuitRecord()
            }
          "
          >刷新</el-button
        >
      </div>
      <ElPagination
        v-model:current-page="pagination.pageNo"
        v-model:page-size="pagination.pageSize"
        :page-sizes="pageSizeList"
        small
        :disabled="isTableLoading"
        layout="total, sizes, prev, pager, next, jumper"
        :total="pagination.totalItemCount"
        @size-change="getMarkAsNotSuitRecord"
        @current-change="getMarkAsNotSuitRecord"
      />
      <div class="w100px" />
    </div>
    <ElDrawer v-model="drawVisibleModelValue" size="400px">
      <JobInfoSnapshot
        v-if="selectedJobInfoForViewSnapshot"
        :job-info="selectedJobInfoForViewSnapshot"
        scene="markAsNotSuitRecord"
        @closed="
          () => {
            gtagRenderer('mansr_closed')
            selectedJobInfoForViewSnapshot = null
          }
        "
      />
    </ElDrawer>
    <ElDrawer v-model="filterConditionDrawerVisible" title="标记时的筛选条件" size="560px">
      <FilterConditionViewer v-if="selectedFilterCondition" :content="selectedFilterCondition" />
    </ElDrawer>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import {
  ElTable,
  ElTableColumn,
  ElButton,
  ElPagination,
  ElDrawer,
  ElTag,
  ElTooltip
} from 'element-plus'
import { type VMarkAsNotSuitLog } from '@geekgeekrun/sqlite-plugin/src/entity/VMarkAsNotSuitLog'
import { PageReq, PagedRes } from '../../../../common/types/pagination'
import JobInfoSnapshot from '../../features/JobInfoSnapshot/index.vue'
import FilterConditionViewer from '../../features/FilterConditionViewer/index.vue'
import { JobMatchMethod, MarkAsNotSuitReason } from '@geekgeekrun/sqlite-plugin/src/enums'
import { transformUtcDateToLocalDate } from '@geekgeekrun/utils/date.mjs'
import { getDaemonClient } from '@renderer/features/daemon-client'
import { gtagRenderer } from '@renderer/utils/gtag'

const tableData = ref<VMarkAsNotSuitLog[]>([])
const pageSizeList = ref<number[]>([100, 200, 300, 400])
const pagination = ref<Omit<PageReq & PagedRes<unknown>, 'data'>>({
  pageNo: 1,
  pageSize: pageSizeList.value[0],
  totalItemCount: 0
})
const getRowKey = (row: VMarkAsNotSuitLog) => {
  return `${row.encryptJobId}@${row.date}`
}
const tableRef = ref<InstanceType<typeof ElTable>>()
const isTableLoading = ref(false)
async function getMarkAsNotSuitRecord() {
  try {
    gtagRenderer('mansr_request_sent', {
      page_no: pagination.value.pageNo,
      page_size: pagination.value.pageSize
    })
    isTableLoading.value = true
    const client = await getDaemonClient()
    const res = await client.queryRecords<VMarkAsNotSuitLog>('markAsNotSuitRecord', {
      pageNo: pagination.value.pageNo,
      pageSize: pagination.value.pageSize
    })
    tableData.value = res.data
    pagination.value = {
      totalItemCount: res.totalItemCount,
      pageNo: res.pageNo,
      pageSize: pagination.value.pageSize
    }
    gtagRenderer('mansr_request_success', {
      page_no: pagination.value.pageNo,
      page_size: pagination.value.pageSize
    })
  } catch (err) {
    gtagRenderer('mansr_request_error', {
      err,
      page_no: pagination.value.pageNo,
      page_size: pagination.value.pageSize
    })
    console.log(err)
    tableData.value = []
  } finally {
    tableRef.value?.setScrollTop(0)
    isTableLoading.value = false
  }
}

getMarkAsNotSuitRecord()

const tableMaxHeight = ref<number | undefined>(undefined)
const tableContainerEl = ref<HTMLElement>()
const setTableMaxHeight = () =>
  (tableMaxHeight.value = tableContainerEl.value?.clientHeight ?? undefined)
onMounted(() => {
  setTableMaxHeight()
  const ro = new ResizeObserver(() => setTableMaxHeight())
  ro.observe(tableContainerEl.value!)
  onBeforeUnmount(() => {
    ro.disconnect()
  })
})

async function handleViewJobOnlineButtonClick(encryptJobId: string) {
  gtagRenderer('view_job_online_button_clicked')
  return await electron.ipcRenderer.invoke('open-site-with-boss-cookie', {
    url: `https://www.zhipin.com/job_detail/${encryptJobId}.html`
  })
}

const drawVisibleModelValue = ref(false)
const selectedJobInfoForViewSnapshot = ref<VMarkAsNotSuitLog | null>(null)

function handleViewJobSnapshotButtonClick(record: VMarkAsNotSuitLog) {
  gtagRenderer('view_job_snapshot_button_clicked')
  selectedJobInfoForViewSnapshot.value = record
  drawVisibleModelValue.value = true
}

const filterConditionDrawerVisible = ref(false)
const selectedFilterCondition = ref('')

function openFilterCondition(record: VMarkAsNotSuitLog) {
  gtagRenderer('view_filter_condition_button_clicked')
  selectedFilterCondition.value = record.filterConditionContent ?? ''
  filterConditionDrawerVisible.value = true
}

/**
 * 一次标记可能有多个不合适原因；旧数据只有单个 markReason。
 * 优先读 notSuitReasons（JSON 数组），解析失败/为空时回退到主原因。
 */
function getRowReasons(row: VMarkAsNotSuitLog): number[] {
  const raw = row.notSuitReasons
  if (raw) {
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (Array.isArray(parsed)) {
        const reasons = [
          ...new Set(parsed.filter((it): it is number => typeof it === 'number'))
        ]
        if (reasons.length) return reasons
      }
    } catch {
      // 旧数据/脏数据：回退
    }
  }
  return typeof row.markReason === 'number' ? [row.markReason] : []
}

const markReasonTopicMap = {
  [MarkAsNotSuitReason.UNKNOWN]: '未知原因',
  [MarkAsNotSuitReason.BOSS_INACTIVE]: 'BOSS不活跃',
  [MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON]: '手动标记不合适',
  [MarkAsNotSuitReason.JOB_NOT_SUIT]: '职位不合适',
  [MarkAsNotSuitReason.JOB_CITY_NOT_SUIT]: '工作地不合适',
  [MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT]: '工作经验不合适',
  [MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT]: '薪资不合适',
  [MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT]: '公司名称不匹配'
}

/**
 * AI 标记的「AI见解」悬浮文本：匹配度 / 见解 / 理由。
 * 列表阶段判定的标记没有详情记录（aiMatchRecordId 为空），给一句说明。
 */
function aiInsightText(row: VMarkAsNotSuitLog) {
  const lines: string[] = []
  if (typeof row.aiMatchScore === 'number' && row.aiMatchScore >= 0) {
    lines.push(`匹配度：${row.aiMatchScore}`)
  }
  if (row.aiMatchExplain) lines.push(`见解：${row.aiMatchExplain}`)
  if (row.aiMatchReason) lines.push(`理由：${row.aiMatchReason}`)
  return lines.length ? lines.join('\n') : '本次 AI 判定未保存详细理由（列表阶段判定）'
}

function formatMarkReason(row: VMarkAsNotSuitLog) {
  switch (row.markReason) {
    case MarkAsNotSuitReason.BOSS_INACTIVE: {
      const extInfo = (() => {
        try {
          return JSON.parse(row.extInfo)
        } catch {
          return null
        }
      })()
      return [
        extInfo?.bossActiveTimeDesc && `BOSS活跃情况：${extInfo.bossActiveTimeDesc}`,
        extInfo?.chosenReasonInUi?.text && `BOSS选项内容：${extInfo.chosenReasonInUi.text}`
      ]
        .filter(Boolean)
        .join('\n')
    }
    case MarkAsNotSuitReason.USER_MANUAL_OPERATION_WITH_UNKNOWN_REASON: {
      const extInfo = (() => {
        try {
          return JSON.parse(row.extInfo)
        } catch {
          return null
        }
      })()
      return [extInfo?.chosenReasonInUi?.text && `BOSS选项内容：${extInfo.chosenReasonInUi.text}`]
        .filter(Boolean)
        .join('\n')
    }
    case MarkAsNotSuitReason.JOB_WORK_EXP_NOT_SUIT:
    case MarkAsNotSuitReason.JOB_CITY_NOT_SUIT: {
      const extInfo = (() => {
        try {
          return JSON.parse(row.extInfo)
        } catch {
          return null
        }
      })()
      return [extInfo?.chosenReasonInUi?.text && `BOSS选项内容：${extInfo.chosenReasonInUi.text}`]
        .filter(Boolean)
        .join('\n')
    }
    case MarkAsNotSuitReason.JOB_SALARY_NOT_SUIT: {
      const extInfo = (() => {
        try {
          return JSON.parse(row.extInfo)
        } catch {
          return null
        }
      })()
      return [
        extInfo?.salaryDesc && `薪资：${extInfo.salaryDesc}`,
        extInfo?.chosenReasonInUi?.text && `BOSS选项内容：${extInfo.chosenReasonInUi.text}`
      ]
        .filter(Boolean)
        .join('\n')
    }
    case MarkAsNotSuitReason.COMPANY_NAME_NOT_SUIT: {
      const extInfo = (() => {
        try {
          return JSON.parse(row.extInfo)
        } catch {
          return null
        }
      })()
      return [extInfo?.chosenReasonInUi?.text && `BOSS选项内容：${extInfo.chosenReasonInUi.text}`]
        .filter(Boolean)
        .join('\n')
    }
    default: {
      return ''
    }
  }
}
</script>

<style scoped lang="scss">
.page-wrap {
  margin: 0 auto;
  max-width: 1000px;
  max-height: 100vh;
  overflow: hidden;
  padding-left: 20px;
  padding-top: 20px;

  .reason-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .reason-tag {
    margin: 0;
  }

  .reason-detail {
    margin-top: 4px;
    max-height: 72px;
    font-size: 12px;
    line-height: 1.4;
    color: #666;
  }

  :deep(.el-drawer) {
    .el-drawer__header {
      padding: 16px 20px;
      margin-bottom: 0;
    }
    .el-drawer__body {
      padding: 0;
      margin: 0 0 20px 20px;
      padding-right: 20px;
    }
  }
}
</style>
