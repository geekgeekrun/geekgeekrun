<template>
  <div class="oobe-llm-config">
    <template v-if="state.llmConfigView === 'choice'">
      <div class="oobe-card oobe-llm-config__choice">
        <div class="oobe-llm-config__choice-title">{{ choiceTitle }}</div>
        <p class="oobe-llm-config__choice-desc">{{ choiceDesc }}</p>
        <div class="oobe-llm-config__choice-actions">
          <el-button
            class="oobe-btn oobe-btn--primary"
            data-testid="oobe-open-llm-config-window"
            :loading="openingWindow"
            :disabled="openingWindow"
            @click="openLlmConfigWindow"
          >
            使用“配置大模型”窗口进行配置
          </el-button>
          <el-button
            class="oobe-btn oobe-btn--soft"
            data-testid="oobe-reset-llm-config"
            :disabled="openingWindow"
            @click="resetAllConfigs"
          >
            重置所有大模型配置以重新配置
          </el-button>
        </div>
        <div class="oobe-field__hint">
          在窗口里点「确定」后继续下一步；点「取消」或直接关窗会停留在本页。
        </div>
        <div v-if="choiceError" class="oobe-inline-error">{{ choiceError }}</div>
      </div>
    </template>

    <template v-else>
      <div class="oobe-card">
        <div class="oobe-form-grid">
          <div class="oobe-field oobe-field--full">
            <div class="oobe-field__label-row">
              <span class="oobe-field__label">服务提供商 Base URL</span>
              <el-dropdown trigger="click" @command="applyPreset">
                <el-button link type="primary" size="small" data-testid="oobe-llm-preset">
                  配置模板
                  <el-icon><ArrowDown /></el-icon>
                </el-button>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="preset in presets"
                      :key="preset.name"
                      :command="preset"
                    >
                      {{ preset.name }}
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
            <el-input
              v-model="state.llmConfig.providerCompleteApiUrl"
              placeholder="https://api.deepseek.com/v1"
              data-testid="oobe-llm-base-url"
            />
            <div class="oobe-field__hint">
              兼容 OpenAI SDK 的服务地址，通常以 <code>/v1</code> 结尾。
            </div>
          </div>

          <div class="oobe-field oobe-field--full">
            <div class="oobe-field__label">要使用的模型（model 参数）</div>
            <el-input
              v-model="state.llmConfig.model"
              placeholder="deepseek-chat"
              data-testid="oobe-llm-model"
            />
          </div>

          <div class="oobe-field">
            <div class="oobe-field__label">深度思考强度（仅推理模型）</div>
            <el-select
              v-model="state.llmConfig.reasoningEffort"
              clearable
              placeholder="不设置"
              class="w100%"
              @clear="state.llmConfig.reasoningEffort = ''"
            >
              <el-option label="低" value="low" />
              <el-option label="中" value="medium" />
              <el-option label="高" value="high" />
            </el-select>
            <div class="oobe-field__hint">
              OpenAI o 系列 / GPT-5 可设置；DeepSeek-R1 自动思考，留空即可。
            </div>
          </div>

          <div class="oobe-field">
            <div class="oobe-field__label">解读最大输出 token</div>
            <el-input-number
              v-model="state.llmConfig.explanationMaxTokens"
              :min="256"
              :max="32768"
              :step="256"
              :precision="0"
              controls-position="right"
              class="w100%"
            />
            <div class="oobe-field__hint">用于「筛选条件解读 / AI 复核」，默认 4096。</div>
          </div>

          <div class="oobe-field oobe-field--full">
            <div class="oobe-field__label">从服务提供商处获取的 API Secret</div>
            <el-input
              v-model="state.llmConfig.providerApiSecret"
              type="password"
              show-password
              placeholder="sk-..."
              data-testid="oobe-llm-secret"
            />
            <div class="oobe-field__hint">
              凭据只保存在本机。若服务商不要求密钥（如本地 Ollama），填一个占位值即可（模板会填
              ollama）。
            </div>
          </div>
        </div>

        <div class="oobe-llm-config__test-row">
          <el-button
            class="oobe-btn oobe-btn--soft"
            :loading="testing"
            data-testid="oobe-llm-test"
            @click="testConnection"
          >
            <el-icon v-if="!testing"><Connection /></el-icon>
            测试连接
          </el-button>
          <span
            v-if="testResult"
            class="oobe-llm-config__test-result"
            :class="testResult.ok ? 'is-success' : 'is-error'"
          >
            <el-icon><component :is="testResult.ok ? CircleCheckFilled : WarningFilled" /></el-icon>
            {{ testResult.message }}
          </span>
          <span v-else class="oobe-field__hint"
            >测试会真实请求一次模型，可能产生少量额度消耗。</span
          >
        </div>
      </div>
      <div v-if="state.llmResetChosen" class="oobe-inline-warning">
        保存后只会保留这一份配置，其他大模型配置会被删除。
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { useOobeStore } from '../store'
import { computed, ref } from 'vue'
import { ElIcon, ElMessage } from 'element-plus'
import { ArrowDown, CircleCheckFilled, Connection, WarningFilled } from '@element-plus/icons-vue'
import { LLM_PRESET_LIST, type LlmPreset } from '@renderer/features/llm-config/presets'
import {
  countConfiguredLlmConfigs,
  createEmptyLlmConfig,
  isLlmFormValid,
  normalizeInitialLlmConfig,
  normalizeLlmConfigForIpc,
  toIpcPlain
} from '../model'
import { oobeGtag } from '../analytics'
const store = useOobeStore()
const state = store.state!
const emit = defineEmits<{ advance: [] }>()

const presets = LLM_PRESET_LIST
const testing = ref(false)
const openingWindow = ref(false)
const choiceError = ref('')
const testResult = ref<{ ok: boolean; message: string } | null>(null)

const choiceTitle = computed(() =>
  state.llmConfigCount > 1 ? '检测到你已配置多个大模型' : '选择大模型配置方式'
)
const choiceDesc = computed(() => {
  if (state.llmConfigCount > 1) {
    return `当前共有 ${state.llmConfigCount} 份大模型配置。为了避免覆盖你的其他模型，请选择一种方式继续。`
  }
  if (state.llmConfigCount === 1) {
    return '当前已有 1 份大模型配置。可以打开配置窗口修改，或重置后重新填写。'
  }
  return '当前没有可用的大模型配置。可以打开配置窗口新增，或重置后重新填写。'
})

function resetAllConfigs(): void {
  // 保留「存在多份配置」这个事实：从表单后退时应回到选择页，而不是直接跳过。
  state.llmConfigView = 'form'
  // 第一次选择重置才清空表单；从表单退回来再点一次时保留用户已填内容。
  if (!state.llmResetChosen) {
    state.llmResetChosen = true
    state.llmConfig = createEmptyLlmConfig()
    testResult.value = null
  }
  choiceError.value = ''
}

async function openLlmConfigWindow(): Promise<void> {
  if (openingWindow.value) return
  openingWindow.value = true
  choiceError.value = ''
  try {
    const result = await window.api.oobe.openLlmConfigWindow()
    if (result.saved) {
      // 配置窗口自己已经把 llm.json 落盘；向导里未保存的内联草稿作废。
      state.llmConfigCount = countConfiguredLlmConfigs(result.llmConfigList)
      state.llmConfigured = result.llmConfigured === true
      state.llmConfig = normalizeInitialLlmConfig(result.llmConfigList)
      state.llmConfigChoiceRequired = state.llmConfigCount > 1
      state.llmConfigView = state.llmConfigChoiceRequired ? 'choice' : 'form'
      state.llmResetChosen = false
      oobeGtag('oobe_llm_config_saved', { mode: 'save' })
      emit('advance')
    }
    // 取消/直接关窗：不修改 llm.json，也不动当前表单内容，停留在当前页。
  } catch (err) {
    choiceError.value = `打开配置大模型窗口失败：${
      err instanceof Error ? err.message : String(err)
    }`
  } finally {
    openingWindow.value = false
  }
}

function applyPreset(preset: LlmPreset): void {
  state.llmConfig.providerCompleteApiUrl = preset.config.providerCompleteApiUrl
  state.llmConfig.model = preset.config.model
  state.llmConfig.reasoningEffort = preset.config.reasoningEffort ?? ''
  state.llmConfig.explanationMaxTokens = preset.config.explanationMaxTokens ?? 4096
  if (preset.config.providerApiSecret) {
    state.llmConfig.providerApiSecret = preset.config.providerApiSecret
  }
  testResult.value = null
}

async function testConnection(): Promise<void> {
  if (testing.value) return
  if (!isLlmFormValid(state.llmConfig)) {
    ElMessage.warning({
      message: '请先填写合法的 Base URL、模型名称与 API Secret',
      grouping: true
    })
    return
  }
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await window.api.oobe.testLlmConfig(
      toIpcPlain(normalizeLlmConfigForIpc(state.llmConfig))
    )
    oobeGtag('oobe_llm_test_result', { ok: testResult.value?.ok === true })
  } catch (err) {
    oobeGtag('oobe_llm_test_result', { ok: false })
    testResult.value = {
      ok: false,
      message: err instanceof Error ? err.message : String(err)
    }
  } finally {
    testing.value = false
  }
}

async function beforeNext(): Promise<boolean> {
  if (!isLlmFormValid(state.llmConfig)) {
    ElMessage.warning({
      message: '请至少填写合法的 Base URL、模型名称与 API Secret',
      grouping: true
    })
    return false
  }
  try {
    const payload = toIpcPlain(normalizeLlmConfigForIpc(state.llmConfig))
    const mode = state.llmResetChosen ? 'overwrite' : 'save'
    const result = state.llmResetChosen
      ? await window.api.oobe.overwriteLlmConfig(payload)
      : await window.api.oobe.saveLlmConfig(payload)
    oobeGtag('oobe_llm_config_saved', { mode })
    state.llmConfigured = result.llmConfigured === true
    state.llmConfigCount = countConfiguredLlmConfigs(result.llmConfigList)
    state.llmConfigChoiceRequired = state.llmConfigCount > 1
    const matched = result.llmConfigList.find(
      (it) =>
        it.providerCompleteApiUrl === state.llmConfig.providerCompleteApiUrl.trim() &&
        it.model === state.llmConfig.model.trim()
    )
    if (matched && typeof matched.id === 'string') {
      state.llmConfig.id = matched.id
    }
    if (!result.llmConfigured) {
      ElMessage.warning({
        message: '配置已保存，但暂时还不能使用大模型；请检查 Base URL / 模型名称 / API Secret',
        grouping: true
      })
      return false
    }
    state.llmConfigView = 'form'
    return true
  } catch (err) {
    ElMessage.error({
      message: `保存大模型配置失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
    return false
  }
}

defineExpose({ beforeNext })
</script>
