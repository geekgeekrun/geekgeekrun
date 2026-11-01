<template>
  <el-dialog
    :model-value="modelValue"
    title="筛选条件解读"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading && !explanation && !reasoning" class="filter-explanation__body">
      <details v-if="hasReasoning" class="filter-explanation__reasoning" open>
        <summary class="filter-explanation__reasoning-summary">深度思考</summary>
        <div class="filter-explanation__reasoning-body">{{ reasoning }}</div>
      </details>
      <el-alert v-if="error" type="error" :closable="false" :title="error">
        <el-button size="small" mt8px @click="requestExplanation()">重试</el-button>
      </el-alert>
      <pre v-else-if="explanation" class="filter-explanation__text">{{ explanation }}</pre>
      <div v-else-if="!loading" class="color-#999">没有可展示的解读结果</div>
    </div>
    <div font-size-12px class="color-#999" line-height-1.6em mt10px>
      解读范围：期望公司、屏蔽公司正则、工作地、薪资、工作经验、职位详情三正则与匹配逻辑、活跃度。
      示例职位为模型根据当前条件构造的说明性例子，不代表实时职位。解读不会修改或保存任何配置。
    </div>
    <template #footer>
      <el-button @click="emit('update:modelValue', false)">关闭</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { pickFilterExplanationConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import { toIpcPlain } from './filter-assets'

const props = defineProps<{ modelValue: boolean; form: Record<string, any> }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const loading = ref(false)
const explanation = ref('')
const reasoning = ref('')
const hasReasoning = computed(() => reasoning.value.trim().length > 0)
const error = ref<string | null>(null)
let currentRequestId = ''

const unsubscribeChunks =
  window.api.filterAuthoring.onExplainFiltersChunk?.((chunk) => {
    if (chunk.requestId !== currentRequestId) return
    if (chunk.type === 'reasoning') {
      reasoning.value += chunk.delta
    } else {
      explanation.value += chunk.delta
    }
  }) ?? (() => {})
onBeforeUnmount(() => unsubscribeChunks())

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) void requestExplanation()
  },
  { immediate: true }
)

function createRequestId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `explain-${Date.now()}-${Math.random().toString(16).slice(2)}`
  )
}

function describeExplanationError(message: string) {
  if (message.includes('EMPTY_EXPLANATION_LENGTH')) {
    return '解读失败：模型输出被截断（达到 token 上限），请在「配置大语言模型」中调大「解读最大输出 token」或换用非推理模型'
  }
  if (message.includes('EMPTY_EXPLANATION_REASONING_ONLY')) {
    return '解读失败：模型只返回了思考内容，没有给出最终解读，请调大「解读最大输出 token」或换用非推理模型'
  }
  if (message.includes('EMPTY_EXPLANATION')) {
    return '解读失败：模型返回了空内容，请调大「解读最大输出 token」或重试'
  }
  return `解读失败：${message}`
}

async function requestExplanation(retryAfterConfig = true) {
  loading.value = true
  error.value = null
  explanation.value = ''
  reasoning.value = ''
  currentRequestId = createRequestId()
  try {
    const result = await window.api.filterAuthoring.explainFilters({
      config: pickFilterExplanationConfig(toIpcPlain(props.form)),
      requestId: currentRequestId
    })
    explanation.value = result.explanation
    reasoning.value = result.reasoning ?? ''
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (message.includes('LLM_CONFIG_MISSING') && retryAfterConfig) {
      try {
        await window.electron.ipcRenderer.invoke('llm-config')
        await requestExplanation(false)
        return
      } catch {
        error.value = '未配置大语言模型，请先完成模型配置后重试'
        return
      }
    }
    error.value = describeExplanationError(message)
  } finally {
    loading.value = false
  }
}

defineExpose({ requestExplanation, reasoning, hasReasoning })
</script>

<style scoped>
.filter-explanation__body {
  min-height: 120px;
}

.filter-explanation__reasoning {
  margin: 0 0 12px;
  padding: 8px 12px;
  border-left: 3px solid var(--el-border-color);
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}

.filter-explanation__reasoning-summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  user-select: none;
}

.filter-explanation__reasoning-body {
  margin-top: 6px;
  max-height: 200px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.filter-explanation__text {
  margin: 0;
  max-height: 60vh;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
}
</style>
