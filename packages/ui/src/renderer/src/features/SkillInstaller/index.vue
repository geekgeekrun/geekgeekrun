<template>
  <el-dialog
    :model-value="modelValue"
    title="安装/升级 AI Skill"
    width="560px"
    class="skill-installer-dialog"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :show-close="stage !== 'progress'"
    @update:model-value="handleVisibleChange"
    @closed="handleClosed"
  >
    <div v-if="stage === 'select'" data-testid="skill-installer-select">
      <div class="intro">你要为哪些 Agent 安装牛人快跑 Skill？</div>
      <div class="hint">
        已安装 / 可升级的工具默认勾选且不可取消；未安装的工具可自行勾选。
      </div>
      <div v-if="store.scanning" class="scanning">正在检测本地 Skill…</div>
      <template v-else-if="tools.length">
        <div class="tool-list">
          <div
            v-for="tool in tools"
            :key="tool.id"
            class="tool-item"
            :data-testid="`skill-tool-${tool.id}`"
          >
            <el-checkbox
              :model-value="checkedIds.includes(tool.id)"
              :disabled="tool.status !== 'not-installed'"
              @change="(value) => toggleTool(tool.id, value)"
            >
              {{ tool.label }}
            </el-checkbox>
            <span class="tool-status">{{ statusText(tool) }}</span>
            <span v-if="tool.status === 'outdated'" class="new-badge">NEW</span>
          </div>
        </div>
      </template>
      <div v-else class="scanning">
        检测失败。
        <el-button type="text" size="small" @click="store.scan()">重试</el-button>
      </div>
    </div>

    <div v-else-if="stage === 'progress'" data-testid="skill-installer-progress">
      <div class="progress-text">
        {{ progressText }}
      </div>
      <el-progress :percentage="progressPercent" :show-text="false" />
      <div v-if="stopRequested" class="progress-tip">正在停止，当前工具完成后不再继续…</div>
    </div>

    <div v-else data-testid="skill-installer-result">
      <div v-if="store.installError" class="failed">{{ store.installError }}</div>
      <div v-if="groups.installSuccess.length" class="result-group success">
        安装成功：{{ groups.installSuccess.map((item) => item.label).join('、') }}
      </div>
      <div v-if="groups.upgradeSuccess.length" class="result-group success">
        升级成功：{{ groups.upgradeSuccess.map((item) => item.label).join('、') }}
      </div>
      <div v-if="groups.installFailed.length" class="result-group failed">
        安装失败：{{ groups.installFailed.map((item) => item.label).join('、') }}
        <div v-for="item in groups.installFailed" :key="item.toolId" class="failure-reason">
          {{ item.label }}：{{ item.error }}
        </div>
      </div>
      <div v-if="groups.upgradeFailed.length" class="result-group failed">
        升级失败：{{ groups.upgradeFailed.map((item) => item.label).join('、') }}
        <div v-for="item in groups.upgradeFailed" :key="item.toolId" class="failure-reason">
          {{ item.label }}：{{ item.error }}
        </div>
      </div>
      <div v-if="groups.noop.length" class="result-group muted">
        已是最新：{{ groups.noop.map((item) => item.label).join('、') }}
      </div>
      <div
        v-for="item in notedResults"
        :key="`note-${item.toolId}`"
        class="result-note"
      >
        {{ item.label }}：{{ item.note }}
      </div>
      <div v-if="stopRequested" class="progress-tip">
        已停止，剩余 {{ Math.max(checkedIds.length - resultCount, 0) }} 项未执行。
      </div>
    </div>

    <template #footer>
      <template v-if="stage === 'select'">
        <el-button size="small" @click="closeDialog">取消</el-button>
        <el-button
          type="primary"
          size="small"
          data-testid="skill-installer-confirm"
          :disabled="!checkedIds.length || store.scanning"
          @click="handleConfirm"
        >
          确认
        </el-button>
      </template>
      <template v-else-if="stage === 'progress'">
        <el-button size="small" :disabled="stopRequested" @click="handleStop">停止</el-button>
      </template>
      <template v-else>
        <el-button type="primary" size="small" @click="closeDialog">确认</el-button>
      </template>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type {
  SkillInstallProgress,
  SkillToolId,
  ToolSkillState
} from '../../../../common/skillInstaller'
import { useSkillInstallerStore } from './store'

const props = defineProps<{ modelValue: boolean }>()
const emit = defineEmits<{ (e: 'update:modelValue', value: boolean): void }>()

const store = useSkillInstallerStore()
const checkedIds = ref<SkillToolId[]>([])
const stopRequested = ref(false)

const tools = computed(() => store.scanResult?.tools ?? [])
const stage = computed<'select' | 'progress' | 'result'>(() => {
  if (store.results !== null) {
    return 'result'
  }
  if (store.installing) {
    return 'progress'
  }
  return 'select'
})

const resultCount = computed(() => store.results?.length ?? 0)

const groups = computed(() => {
  const list = store.results ?? []
  return {
    installSuccess: list.filter((item) => item.action === 'install' && item.status === 'success'),
    upgradeSuccess: list.filter((item) => item.action === 'upgrade' && item.status === 'success'),
    installFailed: list.filter((item) => item.action === 'install' && item.status === 'failed'),
    upgradeFailed: list.filter((item) => item.action === 'upgrade' && item.status === 'failed'),
    noop: list.filter((item) => item.action === 'noop')
  }
})

const notedResults = computed(() =>
  (store.results ?? []).filter((item) => item.status === 'success' && item.note)
)

const progressPercent = computed(() => {
  const progress = store.progress
  if (!progress || progress.total === 0) {
    return 0
  }
  const completed = progress.index - 1 + (progress.phase === 'done' ? 1 : 0)
  return Math.round((completed / progress.total) * 100)
})

const progressText = computed(() => {
  const progress = store.progress
  if (!progress) {
    return '准备安装…'
  }
  const actionText = progress.action === 'upgrade' ? '升级' : progress.action === 'install' ? '安装' : '检查'
  return `正在为 ${progress.label} ${actionText} (${progress.index}/${progress.total})`
})

function initializeSelection(): void {
  const next = tools.value
    .filter((tool) => tool.status !== 'not-installed')
    .map((tool) => tool.id)
  checkedIds.value = next
}

function statusText(tool: ToolSkillState): string {
  const bundled = store.scanResult?.bundledVersion ?? ''
  if (tool.status === 'installed') {
    return `已安装 v${tool.installedVersion ?? '—'}`
  }
  if (tool.status === 'outdated') {
    return `可升级 v${tool.installedVersion ?? '—'} → v${bundled}`
  }
  return tool.toolInstalled ? '未安装 Skill' : '未检测到工具'
}

function toggleTool(id: SkillToolId, value: string | number | boolean): void {
  const checked = Boolean(value)
  if (checked && !checkedIds.value.includes(id)) {
    checkedIds.value = [...checkedIds.value, id]
  } else if (!checked) {
    checkedIds.value = checkedIds.value.filter((item) => item !== id)
  }
}

async function handleConfirm(): Promise<void> {
  if (!checkedIds.value.length || store.installing) {
    return
  }
  stopRequested.value = false
  await store.install([...checkedIds.value])
  // 安装完成后刷新扫描，让入口的 NEW 标与再次打开时的状态同步
  await store.scan()
}

function handleStop(): void {
  stopRequested.value = true
  store.cancel()
}

function handleVisibleChange(value: boolean): void {
  if (value) {
    emit('update:modelValue', true)
  } else {
    closeDialog()
  }
}

function closeDialog(): void {
  if (stage.value === 'progress') {
    return
  }
  store.resetRun()
  stopRequested.value = false
  emit('update:modelValue', false)
}

function handleClosed(): void {
  store.resetRun()
  stopRequested.value = false
  checkedIds.value = []
}

watch(
  () => props.modelValue,
  async (visible) => {
    if (!visible) {
      return
    }
    store.resetRun()
    stopRequested.value = false
    checkedIds.value = []
    await store.scan()
    initializeSelection()
  },
  { immediate: true }
)

watch(
  () => store.scanResult,
  () => {
    if (props.modelValue && stage.value === 'select') {
      initializeSelection()
    }
  }
)

const progressHandler = (_event: unknown, progress: SkillInstallProgress) => {
  store.progress = progress
}

onMounted(() => {
  const ipc = (globalThis as unknown as { electron?: { ipcRenderer?: typeof import('electron').ipcRenderer } })
    .electron?.ipcRenderer
  ipc?.on?.('skill-installer:progress', progressHandler)
})

onUnmounted(() => {
  const ipc = (globalThis as unknown as { electron?: { ipcRenderer?: typeof import('electron').ipcRenderer } })
    .electron?.ipcRenderer
  ipc?.removeListener?.('skill-installer:progress', progressHandler)
})
</script>

<style lang="scss" scoped>
.skill-installer-dialog {
  .intro {
    font-size: 14px;
    margin-bottom: 6px;
  }
  .hint {
    font-size: 12px;
    color: #909399;
    margin-bottom: 12px;
  }
  .scanning {
    font-size: 13px;
    color: #909399;
    padding: 12px 0;
  }
  .tool-list {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 16px;
  }
  .tool-item {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
  }
  .tool-status {
    font-size: 12px;
    color: #909399;
    white-space: nowrap;
  }
  .new-badge {
    font-size: 10px;
    font-weight: 700;
    color: #f56c6c;
    line-height: 1;
  }
  .progress-text {
    font-size: 14px;
    margin-bottom: 12px;
  }
  .progress-tip {
    margin-top: 12px;
    font-size: 12px;
    color: #e6a23c;
  }
  .result-group {
    font-size: 13px;
    margin-bottom: 8px;
    &.success {
      color: #67c23a;
    }
    &.failed,
    .failed {
      color: #f56c6c;
    }
    &.muted {
      color: #909399;
    }
  }
  .failure-reason {
    font-size: 12px;
    color: #f56c6c;
    margin-top: 2px;
  }
  .result-note {
    font-size: 12px;
    color: #909399;
    margin-top: 8px;
  }
  .failed {
    font-size: 13px;
    color: #f56c6c;
    margin-bottom: 8px;
  }
}
</style>
