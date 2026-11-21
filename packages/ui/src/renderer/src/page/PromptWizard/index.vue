<template>
  <div class="prompt-wizard-page">
    <PromptWizardPanel
      v-if="params"
      :show-company-description="params.showCompanyDescription"
      :initial-not-suit-config="params.initialNotSuitConfig"
      :initial-active-range="params.initialActiveRange"
      @finish="handleFinish"
      @cancel="handleCancel"
    />
    <div v-else class="prompt-wizard-page__loading">正在打开向导…</div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import PromptWizardPanel, {
  type WizardConditions
} from '@renderer/features/filter-authoring/PromptWizardPanel.vue'

interface PromptWizardParams {
  showCompanyDescription: boolean
  initialNotSuitConfig: Record<string, number>
  initialActiveRange: number
}

const params = ref<PromptWizardParams | null>(null)

onMounted(async () => {
  params.value = await window.api.promptWizard.getParams()
})

async function handleFinish(conditions: WizardConditions) {
  // IPC 结构化克隆不接受 Vue 的响应式 Proxy
  await window.api.promptWizard.finish(
    JSON.parse(JSON.stringify(conditions)) as Record<string, unknown>
  )
}

async function handleCancel() {
  await window.api.promptWizard.cancel()
}
</script>

<style scoped>
.prompt-wizard-page {
  box-sizing: border-box;
  height: 100vh;
  padding: 16px 24px 20px;
  display: flex;
  flex-direction: column;
  background: #fff;
}

.prompt-wizard-page__loading {
  margin: auto;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
