<template>
  <el-dialog
    :model-value="modelValue"
    title="Skill 安装管理"
    width="680px"
    class="skill-installer-dialog"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    @update:model-value="handleVisibleChange"
    @closed="handleClosed"
  >
    <div v-if="store.scanning" class="scanning" data-testid="skill-installer-scanning">
      正在检测本地 Skill…
    </div>
    <div v-else-if="!tools.length" class="scanning">
      检测失败。
      <el-button type="text" size="small" @click="store.scan()">重试</el-button>
    </div>
    <div v-else class="skill-table-wrap">
      <table class="skill-table">
      <thead>
        <tr>
          <th class="col-check">
            <el-checkbox
              :model-value="allChecked"
              :indeterminate="someChecked"
              :disabled="store.isBusy || !selectableTools.length"
              data-testid="skill-installer-select-all"
              @change="toggleAll"
            />
          </th>
          <th>AI Agent</th>
          <th>Skill 安装状态</th>
          <th>操作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in tools" :key="row.id" :data-testid="`skill-tool-${row.id}`">
          <td class="col-check">
            <el-checkbox
              :model-value="checkedIds.includes(row.id)"
              :disabled="store.isBusy || isRowBusy(row)"
              @change="(value) => toggleTool(row.id, value)"
            />
          </td>
          <td>{{ row.label }}</td>
          <td>
            <span
              :class="{
                'is-error': row.status === 'unknown' || row.status === 'appOutdated'
              }"
              >{{ statusText(row) }}</span
            >
          </td>
          <td class="col-actions">
            <el-button
              v-if="canOpenDir(row)"
              type="text"
              size="small"
              data-testid="skill-installer-open-dir"
              @click="handleOpenDir(row)"
            >
              打开Skill目录
            </el-button>
            <el-button
              v-if="row.status === 'not-installed' || row.status === 'unknown'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              @click="handleInstall(row)"
            >
              安装
            </el-button>
            <el-button
              v-if="row.status === 'outdated'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              @click="handleInstall(row)"
            >
              升级
            </el-button>
            <el-button
              v-if="row.status === 'installed'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              @click="handleReinstall(row)"
            >
              重装
            </el-button>
            <el-button
              v-if="row.status === 'appOutdated'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              data-testid="skill-installer-upgrade-app"
              @click="openReleasePage(row)"
            >
              下载新版应用
            </el-button>
            <el-button
              v-if="row.status === 'appOutdated'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              data-testid="skill-installer-downgrade"
              @click="handleDowngrade(row)"
            >
              降级覆盖
            </el-button>
            <el-button
              v-if="row.status !== 'not-installed'"
              type="text"
              size="small"
              :disabled="store.isBusy"
              @click="handleDelete(row)"
            >
              删除
            </el-button>
          </td>
        </tr>
        </tbody>
      </table>
    </div>

    <template #footer>
      <div class="footer-actions">
        <el-button
          size="small"
          :disabled="!checkedIds.length || store.isBusy"
          data-testid="skill-installer-batch-install"
          @click="handleBatchInstall"
        >
          一键安装/重装/升级
        </el-button>
        <el-button
          size="small"
          type="danger"
          plain
          :disabled="!checkedIds.length || store.isBusy"
          data-testid="skill-installer-batch-delete"
          @click="handleBatchDelete"
        >
          一键删除
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  SKILL_RELEASE_PAGE_URL,
  type SkillDeleteResult,
  type SkillInstallResult,
  type SkillToolId,
  type ToolSkillState
} from '../../../../common/skillInstaller'
import { useSkillInstallerStore } from './store'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import { ANALYTICS_SCENES, SKILL_INSTALLER_ANALYTICS_EVENTS } from '../../../../common/analyticsEvents'

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.skillInstaller, ...params })
}

function okOfResult(result: { status?: string } | undefined): boolean {
  return result?.status === 'success'
}

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

const store = useSkillInstallerStore()
const checkedIds = ref<SkillToolId[]>([])

const tools = computed(() => store.scanResult?.tools ?? [])

const selectableTools = computed(() =>
  tools.value.filter((row) => !store.isBusy && !isRowBusy(row))
)

const allChecked = computed(() => {
  const selectable = selectableTools.value
  return (
    selectable.length > 0 &&
    selectable.every((row) => checkedIds.value.includes(row.id))
  )
})

const someChecked = computed(() => {
  const selectable = selectableTools.value
  const checked = selectable.filter((row) => checkedIds.value.includes(row.id)).length
  return checked > 0 && checked < selectable.length
})

function toggleAll(value: string | number | boolean): void {
  checkedIds.value = Boolean(value)
    ? selectableTools.value.map((row) => row.id)
    : []
}

function isRowBusy(row: ToolSkillState): boolean {
  return Boolean(store.busy[row.id])
}

function statusText(row: ToolSkillState): string {
  const busy = store.busy[row.id]
  if (busy === 'installing') {
    return '正在安装'
  }
  if (busy === 'deleting') {
    return '正在删除'
  }
  const bundled = store.scanResult?.bundledVersion ?? ''
  if (row.status === 'installed') {
    return `已安装 v${row.installedVersion ?? '—'}`
  }
  if (row.status === 'outdated') {
    return `可升级 v${row.installedVersion ?? '—'} → v${bundled}`
  }
  if (row.status === 'unknown') {
    return '未识别'
  }
  if (row.status === 'appOutdated') {
    return `本地版本更高 v${row.installedVersion ?? '—'}（应用过旧）`
  }
  return '未安装'
}

/** 只要工具下存在 skills 目录就展示，与本产品 Skill 是否安装无关；安装中行数据尚未重扫，也允许打开 */
function canOpenDir(row: ToolSkillState): boolean {
  return row.skillDirExists || store.busy[row.id] === 'installing'
}

async function handleOpenDir(row: ToolSkillState): Promise<void> {
  const result = await store.openSkillDir(row.id)
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.openDirClicked, {
    tool_id: row.id,
    ok: result.ok === true
  })
  if (!result.ok) {
    ElMessage.error(`${row.label}：${result.error ?? '打开目录失败'}`)
  }
}

function openReleasePage(row: ToolSkillState): void {
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.releasePageClicked, { tool_id: row.id })
  ;(
    globalThis as unknown as { electron?: { ipcRenderer?: { send: (ch: string, v: string) => void } } }
  ).electron?.ipcRenderer?.send('open-external-link', SKILL_RELEASE_PAGE_URL)
}

function toggleTool(id: SkillToolId, value: string | number | boolean): void {
  if (Boolean(value)) {
    if (!checkedIds.value.includes(id)) {
      checkedIds.value = [...checkedIds.value, id]
    }
  } else {
    checkedIds.value = checkedIds.value.filter((item) => item !== id)
  }
}

function uncheck(id: SkillToolId): void {
  checkedIds.value = checkedIds.value.filter((item) => item !== id)
}

function checkedRows(): ToolSkillState[] {
  return tools.value.filter((tool) => checkedIds.value.includes(tool.id))
}

async function confirmUnknown(rows: ToolSkillState[], actionText: string): Promise<boolean> {
  if (!rows.length) {
    return true
  }
  const names = rows.map((row) => row.label).join('、')
  try {
    await ElMessageBox.confirm(
      `检测到同名 Skill，但版本未知（可能由其它应用创建）：${names}。仍要${actionText}吗？`,
      '确认继续',
      {
        type: 'warning',
        confirmButtonText: '继续',
        cancelButtonText: '取消',
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
    return true
  } catch {
    return false
  }
}

function reportResults(
  results: Array<SkillInstallResult | SkillDeleteResult>,
  actionLabel: string
): void {
  if (!results.length) {
    return
  }
  const succeeded = results.filter((result) => result.status === 'success')
  const failed = results.filter((result) => result.status === 'failed')
  const firstError = failed[0]?.error
  const firstErrorText = firstError ? `；${failed[0].label}：${firstError}` : ''

  if (results.length === 1) {
    const result = results[0]
    if (result.status === 'success') {
      ElMessage.success(`${result.label}：${actionLabel}成功`)
    } else {
      ElMessage.error(`${result.label}：${result.error ?? `${actionLabel}失败`}`)
    }
    return
  }

  if (!failed.length) {
    ElMessage.success(`${actionLabel}成功：${succeeded.length} 个`)
    return
  }
  if (!succeeded.length) {
    ElMessage.error(`${actionLabel}失败：${failed.length} 个${firstErrorText}`)
    return
  }
  ElMessage.error(
    `${actionLabel}：成功 ${succeeded.length} 个，失败 ${failed.length} 个${firstErrorText}`
  )
}

async function runSingleInstall(
  row: ToolSkillState,
  action: 'install' | 'reinstall' | 'downgrade',
  label: string,
  forceIds: SkillToolId[] = [],
  allowDowngradeIds: SkillToolId[] = []
): Promise<void> {
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.actionClicked, {
    action,
    tool_id: row.id,
    status: row.status
  })
  uncheck(row.id)
  const results = await store.installTools([row.id], forceIds, allowDowngradeIds)
  const result = results.find((it) => it.toolId === row.id)
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.actionFinished, {
    action,
    tool_id: row.id,
    ok: okOfResult(result)
  })
  reportResults(results, label)
}

async function handleInstall(row: ToolSkillState): Promise<void> {
  if (store.isBusy) {
    return
  }
  if (row.status === 'unknown' && !(await confirmUnknown([row], '安装'))) {
    return
  }
  await runSingleInstall(row, 'install', '安装')
}

async function handleReinstall(row: ToolSkillState): Promise<void> {
  if (store.isBusy) {
    return
  }
  await runSingleInstall(row, 'reinstall', '重装', [row.id])
}

async function handleDowngrade(row: ToolSkillState): Promise<void> {
  if (store.isBusy) {
    return
  }
  const bundled = store.scanResult?.bundledVersion ?? ''
  try {
    await ElMessageBox.confirm(
      `本地 Skill 版本（v${row.installedVersion ?? '—'}）高于当前应用内置版本（v${bundled}）。` +
        '继续会把本地文件覆盖为旧版本，建议优先下载新版应用。仍要降级覆盖吗？',
      '降级覆盖',
      {
        type: 'warning',
        confirmButtonText: '降级覆盖',
        cancelButtonText: '取消',
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
  } catch {
    return
  }
  await runSingleInstall(row, 'downgrade', '降级覆盖', [], [row.id])
}

async function handleDelete(row: ToolSkillState): Promise<void> {
  if (store.isBusy) {
    return
  }
  if (row.status === 'unknown' && !(await confirmUnknown([row], '删除'))) {
    return
  }
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.actionClicked, {
    action: 'delete',
    tool_id: row.id,
    status: row.status
  })
  uncheck(row.id)
  const results = await store.deleteTools([row.id])
  const result = results.find((it) => it.toolId === row.id)
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.actionFinished, {
    action: 'delete',
    tool_id: row.id,
    ok: okOfResult(result)
  })
  reportResults(results, '删除')
}

async function handleBatchInstall(): Promise<void> {
  if (store.isBusy || !checkedIds.value.length) {
    return
  }
  const rows = checkedRows()
  const appOutdated = rows.filter((row) => row.status === 'appOutdated')
  if (appOutdated.length) {
    ElMessage.warning(
      `${appOutdated.map((row) => row.label).join('、')} 的本地版本更高，请单独选择「下载新版应用」或「降级覆盖」。`
    )
  }
  const actionable = rows.filter((row) => row.status !== 'appOutdated')
  const unknown = actionable.filter((row) => row.status === 'unknown')
  if (unknown.length && !(await confirmUnknown(unknown, '安装/升级'))) {
    return
  }
  const ids = actionable.map((row) => row.id)
  const forceIds = actionable
    .filter((row) => row.status === 'installed')
    .map((row) => row.id)
  if (!ids.length) return
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.batchActionClicked, {
    action: 'install',
    tool_count: ids.length,
    tool_ids: ids.join(',')
  })
  checkedIds.value = []
  const results = await store.installTools(ids, forceIds)
  const success = results.filter((it) => it.status === 'success').length
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.batchActionFinished, {
    action: 'install',
    total: results.length,
    success,
    failed: results.length - success
  })
  reportResults(results, '批量安装')
}

async function handleBatchDelete(): Promise<void> {
  if (store.isBusy || !checkedIds.value.length) {
    return
  }
  const rows = checkedRows()
  const unknown = rows.filter((row) => row.status === 'unknown')
  if (unknown.length && !(await confirmUnknown(unknown, '删除'))) {
    return
  }
  const ids = rows.map((row) => row.id)
  if (!ids.length) return
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.batchActionClicked, {
    action: 'delete',
    tool_count: ids.length,
    tool_ids: ids.join(',')
  })
  checkedIds.value = []
  const results = await store.deleteTools(ids)
  const success = results.filter((it) => it.status === 'success').length
  report(SKILL_INSTALLER_ANALYTICS_EVENTS.batchActionFinished, {
    action: 'delete',
    total: results.length,
    success,
    failed: results.length - success
  })
  reportResults(results, '批量删除')
}

function handleVisibleChange(value: boolean): void {
  if (value) {
    emit('update:modelValue', true)
  } else {
    closeDialog()
  }
}

function closeDialog(): void {
  if (store.isBusy) {
    store.cancel()
  }
  emit('update:modelValue', false)
}

function handleClosed(): void {
  store.resetBusy()
  checkedIds.value = []
}

watch(
  () => props.modelValue,
  async (visible) => {
    if (!visible) {
      return
    }
    checkedIds.value = []
    await store.scan()
  },
  { immediate: true }
)
</script>

<style lang="scss" scoped>
.skill-installer-dialog {
  .scanning {
    font-size: 13px;
    color: var(--el-text-color-secondary);
    padding: 16px 0;
  }
  .skill-table-wrap {
    max-height: 60vh;
    overflow: auto;
  }
  .skill-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    /* 让 sticky 表头与表体处于同一个 stacking context，表头的 z-index 才能压住行内复选框 */
    isolation: isolate;
    th,
    td {
      padding: 8px 10px;
      text-align: left;
      border-bottom: 1px solid var(--el-border-color-lighter);
    }
    th {
      color: var(--el-text-color-secondary);
      font-weight: 500;
      font-size: 12px;
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--el-bg-color);
    }
    .col-check {
      width: 40px;
    }
    .col-actions {
      white-space: nowrap;
      :deep(.el-button) {
        padding: 0;
        margin-left: 0;
        & + .el-button {
          margin-left: 12px;
        }
      }
    }
  }
  .is-error {
    color: var(--el-color-warning);
  }
  .footer-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}
</style>
