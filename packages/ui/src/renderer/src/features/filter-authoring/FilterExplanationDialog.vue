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
        <div
          ref="reasoningBodyRef"
          class="filter-explanation__reasoning-body"
          @scroll="handleReasoningScroll"
        >
          <span>{{ reasoning }}</span
          ><span v-if="reasoningTyping" class="filter-explanation__caret" aria-hidden="true" />
        </div>
      </details>
      <el-alert v-if="error" type="error" :closable="false" :title="error">
        <el-button size="small" mt8px @click="requestExplanation()">重试</el-button>
      </el-alert>
      <pre
        v-else-if="explanation"
        ref="explanationTextRef"
        class="filter-explanation__text"
        @scroll="handleExplanationScroll"
      ><span>{{ explanation }}</span><span
          v-if="explanationTyping"
          class="filter-explanation__caret"
          aria-hidden="true"
        /></pre>
      <div v-else-if="!loading && !hasPendingTyping" class="color-#999">没有可展示的解读结果</div>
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
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { pickFilterExplanationConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import { toIpcPlain } from './filter-assets'

const props = defineProps<{ modelValue: boolean; form: Record<string, any> }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const STICK_TO_BOTTOM_THRESHOLD_PX = 40
const TYPE_INTERVAL_MS = 100
const TYPE_CHARS_MIN = 50
const TYPE_CHARS_MAX = 150

const loading = ref(false)
const explanation = ref('')
const reasoning = ref('')
const explanationQueue = ref('')
const reasoningQueue = ref('')
const hasReasoning = computed(() => (reasoning.value + reasoningQueue.value).trim().length > 0)
const error = ref<string | null>(null)
const activeStream = ref<'reasoning' | 'content' | null>(null)
const reasoningTyping = computed(
  () => reasoningQueue.value.length > 0 || (loading.value && activeStream.value === 'reasoning')
)
const explanationTyping = computed(
  () =>
    reasoningQueue.value.length === 0 &&
    (explanationQueue.value.length > 0 || (loading.value && activeStream.value === 'content'))
)
const hasPendingTyping = computed(
  () => reasoningQueue.value.length > 0 || explanationQueue.value.length > 0
)
const reasoningBodyRef = ref<HTMLElement | null>(null)
const explanationTextRef = ref<HTMLElement | null>(null)
let reasoningFollowsBottom = true
let explanationFollowsBottom = true
let currentRequestId = ''
let typeTimer: ReturnType<typeof setInterval> | null = null

function startTyping() {
  if (typeTimer === null) typeTimer = setInterval(flushTyping, TYPE_INTERVAL_MS)
}

function stopTyping() {
  if (typeTimer !== null) {
    clearInterval(typeTimer)
    typeTimer = null
  }
}

function pickTypeSize() {
  return TYPE_CHARS_MIN + Math.floor(Math.random() * (TYPE_CHARS_MAX - TYPE_CHARS_MIN + 1))
}

function typeReasoningBatch() {
  if (!reasoningQueue.value) return
  const size = pickTypeSize()
  reasoning.value += reasoningQueue.value.slice(0, size)
  reasoningQueue.value = reasoningQueue.value.slice(size)
}

function typeExplanationBatch() {
  if (!explanationQueue.value) return
  const size = pickTypeSize()
  explanation.value += explanationQueue.value.slice(0, size)
  explanationQueue.value = explanationQueue.value.slice(size)
}

function flushTyping() {
  if (reasoningQueue.value) typeReasoningBatch()
  else typeExplanationBatch()
  if (!loading.value && !reasoningQueue.value && !explanationQueue.value) stopTyping()
}

function reconcileFinalText(display: string, queued: string, finalText: string) {
  if (!display && !queued) return { display: finalText, queue: '' }
  if (finalText.startsWith(display)) {
    return { display, queue: finalText.slice(display.length) }
  }
  return { display: finalText, queue: '' }
}

function isNearBottom(el: HTMLElement) {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= STICK_TO_BOTTOM_THRESHOLD_PX
}

function handleReasoningScroll() {
  if (reasoningBodyRef.value) reasoningFollowsBottom = isNearBottom(reasoningBodyRef.value)
}

function handleExplanationScroll() {
  if (explanationTextRef.value) explanationFollowsBottom = isNearBottom(explanationTextRef.value)
}

function scrollToBottom(el: HTMLElement | null, followsBottom: boolean) {
  if (el && followsBottom) el.scrollTop = el.scrollHeight
}

watch(reasoning, async () => {
  await nextTick()
  scrollToBottom(reasoningBodyRef.value, reasoningFollowsBottom)
})

watch(explanation, async () => {
  await nextTick()
  scrollToBottom(explanationTextRef.value, explanationFollowsBottom)
})

const unsubscribeChunks =
  window.api.filterAuthoring.onExplainFiltersChunk?.((chunk) => {
    if (chunk.requestId !== currentRequestId || !loading.value) return
    if (chunk.type === 'reasoning') {
      reasoningQueue.value += chunk.delta
      activeStream.value = 'reasoning'
    } else {
      explanationQueue.value += chunk.delta
      activeStream.value = 'content'
    }
  }) ?? (() => {})
onBeforeUnmount(() => {
  unsubscribeChunks()
  stopTyping()
})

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
  explanationQueue.value = ''
  reasoningQueue.value = ''
  activeStream.value = null
  reasoningFollowsBottom = true
  explanationFollowsBottom = true
  currentRequestId = createRequestId()
  startTyping()
  try {
    const result = await window.api.filterAuthoring.explainFilters({
      config: pickFilterExplanationConfig(toIpcPlain(props.form)),
      requestId: currentRequestId
    })
    const finalExplanation = reconcileFinalText(
      explanation.value,
      explanationQueue.value,
      result.explanation
    )
    explanation.value = finalExplanation.display
    explanationQueue.value = finalExplanation.queue
    const finalReasoning = reconcileFinalText(
      reasoning.value,
      reasoningQueue.value,
      result.reasoning ?? ''
    )
    reasoning.value = finalReasoning.display
    reasoningQueue.value = finalReasoning.queue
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
    reasoningQueue.value = ''
    explanationQueue.value = ''
    error.value = describeExplanationError(message)
  } finally {
    activeStream.value = null
    loading.value = false
    if (!reasoningQueue.value && !explanationQueue.value) stopTyping()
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

.filter-explanation__caret {
  display: inline-block;
  width: 0.5em;
  height: 1em;
  margin-left: 2px;
  vertical-align: text-bottom;
  background: #66c5ac;
  animation: filter-explanation-caret-blink 1s step-end infinite;
}

@keyframes filter-explanation-caret-blink {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0;
  }
}
</style>
