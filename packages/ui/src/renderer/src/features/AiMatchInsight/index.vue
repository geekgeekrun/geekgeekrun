<template>
  <ElTooltip placement="top" :show-after="200">
    <template #content>
      <div
        style="max-width: 420px; white-space: pre-wrap; line-height: 1.6; font-size: 12px"
        >{{ insightText }}</div
      >
    </template>
    <ElTag size="small" type="success" class="ai-match-insight-tag">
      <span class="ai-insight-label">
        AI匹配度：{{ scoreText }}<QuestionFilled class="ai-insight-icon" />
      </span>
    </ElTag>
  </ElTooltip>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElTag, ElTooltip } from 'element-plus'
import { QuestionFilled } from '@element-plus/icons-vue'

/**
 * AI 判定入口：匹配度 + 带圈问号，悬浮展示 AI 给出的见解与理由。
 * 只应由「AI 匹配」的记录渲染；非 AI 记录由调用方决定不展示。
 */
const props = defineProps<{
  score?: number | null
  explain?: string | null
  reason?: string | null
}>()

/** AI 评分取值 0-100（-1 表示模型没给分），按百分比展示；没有记录时显示「未知」 */
const scoreText = computed(() =>
  typeof props.score === 'number' && props.score >= 0 ? `${props.score}%` : '未知'
)

const insightText = computed(() => {
  const lines: string[] = []
  if (props.explain) lines.push(`见解：${props.explain}`)
  if (props.reason) lines.push(`理由：${props.reason}`)
  return lines.length ? lines.join('\n') : '本次 AI 判定未保存详细理由（列表阶段判定）'
})
</script>

<style scoped>
.ai-match-insight-tag {
  margin: 0;
}

/* 文字与带圈问号垂直居中 */
.ai-insight-label {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.ai-insight-icon {
  width: 1em;
  height: 1em;
}
</style>
