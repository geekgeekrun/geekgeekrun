<template>
  <span
    class="filter-status-dot"
    :class="`is-${status}`"
    :data-status="status"
    :data-testid="testId"
    role="button"
    tabindex="0"
    :aria-label="ariaLabel"
    :title="hint"
    @dblclick.stop="emit('reset')"
    @keydown.enter.prevent="emit('reset')"
  />
</template>

<script setup lang="ts">
import { computed } from 'vue'

type FilterStatus = 'idle' | 'active' | 'error'

const props = withDefaults(
  defineProps<{
    status?: FilterStatus
    label?: string
    testId?: string
    resetHint?: string
  }>(),
  { status: 'idle', label: '', testId: undefined, resetHint: '双击恢复初始值' }
)

const emit = defineEmits<{ reset: [] }>()

const statusText = computed(
  () =>
    ({
      idle: '未设置，不作为筛选条件',
      active: '生效中',
      error: '有误，需要修正'
    })[props.status]
)

const hint = computed(() => `${statusText.value}（${props.resetHint}）`)
const ariaLabel = computed(() => `${props.label || '筛选条件'}：${statusText.value}`)
</script>

<style scoped>
/*
 * 圆点是标题文本所在元素的首个内联子元素：纵向位置由文本行盒决定，
 * 因此每个筛选项都落在同一条文字中线上，不随标题容器高度变化。
 * 父元素需要有 1.25em 的左内边距，负外边距把圆点推到文本左侧。
 */
.filter-status-dot {
  display: inline-block;
  width: 0.75em;
  height: 0.75em;
  margin-left: -1.25em;
  margin-right: 0.5em;
  vertical-align: middle;
  /* middle 以基线为准，中文字形的视觉中心略高，上移 0.1em 让两者重合 */
  position: relative;
  top: -0.1em;
  border-radius: 50%;
  background-color: #c0c4cc;
  cursor: pointer;
  transition: background-color 0.15s ease;
}
.filter-status-dot:hover {
  box-shadow: 0 0 0 0.2em rgb(0 0 0 / 6%);
}
.filter-status-dot:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}
.filter-status-dot.is-active {
  background-color: #67c23a;
}
.filter-status-dot.is-error {
  background-color: #f56c6c;
}
</style>
