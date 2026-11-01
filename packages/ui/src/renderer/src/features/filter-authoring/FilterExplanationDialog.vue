<template>
  <el-dialog
    :model-value="modelValue"
    title="筛选条件解读"
    width="760px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="filter-explanation__body">
      <blockquote v-if="reasoning" class="filter-explanation__reasoning">
        <div class="filter-explanation__reasoning-label">深度思考</div>
        {{ reasoning }}
      </blockquote>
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
import { ref, watch } from 'vue'
import { pickFilterExplanationConfig } from '@geekgeekrun/geek-auto-start-chat-with-boss/filter-explainer.mjs'
import { toIpcPlain } from './filter-assets'

const props = defineProps<{ modelValue: boolean; form: Record<string, any> }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

const loading = ref(false)
const explanation = ref('')
const reasoning = ref('')
const error = ref<string | null>(null)

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) void requestExplanation()
  },
  { immediate: true }
)

async function requestExplanation(retryAfterConfig = true) {
  loading.value = true
  error.value = null
  explanation.value = ''
  reasoning.value = ''
  try {
    const result = await window.api.filterAuthoring.explainFilters({
      config: pickFilterExplanationConfig(toIpcPlain(props.form))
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
    error.value = `解读失败：${message}`
  } finally {
    loading.value = false
  }
}

defineExpose({ requestExplanation, reasoning })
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
  max-height: 200px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-word;
}

.filter-explanation__reasoning-label {
  margin-bottom: 4px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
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
