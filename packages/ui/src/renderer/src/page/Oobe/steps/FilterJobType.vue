<template>
  <div class="oobe-job-type">
    <div class="oobe-card">
      <div class="oobe-filter__head">
        <div>
          <h3>选择职位类型</h3>
          <p>
            选项来自 BOSS 官方职位类型枚举。勾选一级/二级分类会连同其下所有子类型一起生效；
            不选择表示不限职位类型。
          </p>
        </div>
        <el-button
          class="oobe-btn oobe-btn--ghost"
          :disabled="!hasSelection"
          @click="clearSelection"
        >
          清空
        </el-button>
      </div>

      <div v-if="state.jobTypeNames.length" class="oobe-tag-list">
        <el-tag
          v-for="name in state.jobTypeNames"
          :key="name"
          effect="plain"
          closable
          @close="removeName(name)"
        >
          {{ name }}
        </el-tag>
      </div>
      <div v-else-if="state.jobTypeRegExp" class="oobe-job-type__existing">
        <el-icon><InfoFilled /></el-icon>
        已从主面板读取到一份职位类型条件。重新选择会覆盖它。
        <code class="oobe-job-type__regex">{{ regexPreview }}</code>
      </div>
      <div v-else class="oobe-filter__empty">尚未选择职位类型，将不限职位类型</div>

      <el-button
        class="oobe-btn oobe-btn--primary oobe-job-type__browse"
        data-testid="oobe-open-job-type-picker"
        @click="pickerVisible = true"
      >
        <el-icon><Search /></el-icon>
        浏览全部职位类型
      </el-button>
    </div>

    <div v-if="state.extraJobFilterPresent" class="oobe-job-type__warning">
      <el-icon><InfoFilled /></el-icon>
      主面板中还设置了「职位名称 / 职位描述」正则。本向导不编辑它们；完成向导时会整体覆盖配置，
      这两项会恢复为默认（不限），如需保留请先在主面板记录。
    </div>

    <JobTypePickerDialog v-model="pickerVisible" surface="oobe" @apply="handleApply" />
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed, ref } from 'vue'
import { ElIcon } from 'element-plus'
import { InfoFilled, Search } from '@element-plus/icons-vue'
import JobTypePickerDialog from '@renderer/features/filter-authoring/JobTypePickerDialog.vue'
import { buildJobTypeRegExpFromNames } from '@geekgeekrun/geek-auto-start-chat-with-boss/boss-position-types.mjs'
const store = useOobeStore()
const state = store.state!

const pickerVisible = ref(false)

const hasSelection = computed(() => state.jobTypeNames.length > 0 || Boolean(state.jobTypeRegExp))

const regexPreview = computed(() => {
  const pattern = state.jobTypeRegExp
  if (pattern.length <= 90) return pattern
  return `${pattern.slice(0, 90)}…`
})

function handleApply(pattern: string, names: string[]): void {
  state.jobTypeRegExp = pattern
  state.jobTypeNames = [...names]
  state.jobTypeWasConfigured = true
}

function removeName(name: string): void {
  const next = state.jobTypeNames.filter((it) => it !== name)
  state.jobTypeNames = next
  state.jobTypeRegExp = buildJobTypeRegExpFromNames(next)
  state.jobTypeWasConfigured = Boolean(state.jobTypeRegExp)
}

function clearSelection(): void {
  state.jobTypeNames = []
  state.jobTypeRegExp = ''
  state.jobTypeWasConfigured = false
}
</script>
