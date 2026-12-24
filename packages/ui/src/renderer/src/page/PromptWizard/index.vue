<template>
  <div class="prompt-wizard-page">
    <PromptWizardPanel
      v-if="params"
      ref="panelRef"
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
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import PromptWizardPanel, {
  type WizardConditions
} from '@renderer/features/filter-authoring/PromptWizardPanel.vue'
import { gtagRenderer as baseGtagRenderer } from '@renderer/utils/gtag'
import {
  ANALYTICS_SCENES,
  FILTER_AUTHORING_ANALYTICS_EVENTS
} from '../../../../common/analyticsEvents'

interface PromptWizardParams {
  showCompanyDescription: boolean
  initialNotSuitConfig: Record<string, number>
  initialActiveRange: number
}

function report(name: string, params: Record<string, unknown> = {}): void {
  baseGtagRenderer(name, { scene: ANALYTICS_SCENES.promptWizard, ...params })
}

const params = ref<PromptWizardParams | null>(null)
const panelRef = ref<InstanceType<typeof PromptWizardPanel> | null>(null)
const purpose = ref<'prompt' | 'rule'>('prompt')
let settled = false
let lastStep = -1

function currentStep(): number {
  const step = (panelRef.value as unknown as { step?: number } | null)?.step
  return typeof step === 'number' ? step : Math.max(0, lastStep)
}

watch(
  () => [purpose.value, (panelRef.value as unknown as { step?: number } | null)?.step] as const,
  ([, step]) => {
    if (!params.value) return
    const value = typeof step === 'number' ? step : 0
    if (lastStep === -1) {
      lastStep = value
      return
    }
    if (value === lastStep) return
    lastStep = value
    report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptWizardStepChanged, {
      purpose: purpose.value,
      step: value
    })
  },
  { flush: 'post' }
)

onMounted(async () => {
  params.value = await window.api.promptWizard.getParams()
  purpose.value = params.value.showCompanyDescription ? 'prompt' : 'rule'
})

async function handleFinish(conditions: WizardConditions) {
  settled = true
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptWizardFinished, { purpose: purpose.value })
  // IPC 结构化克隆不接受 Vue 的响应式 Proxy
  await window.api.promptWizard.finish(
    JSON.parse(JSON.stringify(conditions)) as Record<string, unknown>
  )
}

async function handleCancel() {
  settled = true
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptWizardCancelled, {
    purpose: purpose.value,
    step: currentStep()
  })
  await window.api.promptWizard.cancel()
}

onBeforeUnmount(() => {
  if (settled || !params.value) return
  settled = true
  report(FILTER_AUTHORING_ANALYTICS_EVENTS.promptWizardCancelled, {
    purpose: purpose.value,
    step: currentStep()
  })
})
</script>

<style scoped>
.prompt-wizard-page {
  box-sizing: border-box;
  height: 100vh;
  padding: 16px 24px 20px;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
}
.prompt-wizard-page__loading {
  margin: auto;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
</style>
