<template>
  <div class="oobe">
    <div class="oobe__aurora oobe__aurora--one"></div>
    <div class="oobe__aurora oobe__aurora--two"></div>

    <div v-if="!state" class="oobe__boot">
      <div v-if="!loadError" class="oobe__boot-card">
        <el-icon class="is-loading oobe__boot-icon"><Loading /></el-icon>
        <div>正在读取你的配置…</div>
      </div>
      <div v-else class="oobe__boot-card">
        <div class="oobe__boot-title">暂时无法打开配置向导</div>
        <div class="oobe__boot-error">{{ loadError }}</div>
        <div class="oobe__boot-actions">
          <el-button class="oobe-btn oobe-btn--primary" @click="loadInitial">重试</el-button>
          <el-button class="oobe-btn oobe-btn--soft" @click="handleLoadErrorClose">关闭窗口</el-button>
        </div>
      </div>
    </div>

    <div v-else class="oobe-shell">
      <aside class="oobe-rail">
        <div class="oobe-brand">
          <img class="oobe-brand__logo" :src="iconUrl" alt="牛人快跑" />
          <div>
            <div class="oobe-brand__name">牛人快跑</div>
            <div class="oobe-brand__sub">GeekGeekRun · 配置向导</div>
          </div>
        </div>

        <div class="oobe-rail__steps">
          <template v-for="(step, index) in OOBE_STEPS" :key="step.key">
            <div
              v-if="index === 0 || step.phase !== OOBE_STEPS[index - 1].phase"
              class="oobe-rail__phase"
            >
              {{ step.phase }}
            </div>
            <button
              type="button"
              class="oobe-step-item"
              :class="stepItemClass(step)"
              :disabled="!isStepClickable(step)"
              :aria-current="step.key === currentStepKey ? 'step' : undefined"
              @click="goToStep(step.key)"
            >
              <span class="oobe-step-item__dot">
                <el-icon v-if="isStepDone(step)"><Check /></el-icon>
                <span v-else-if="isStepSkipped(step)">—</span>
                <span v-else>{{ index + 1 }}</span>
              </span>
              <span class="oobe-step-item__name">{{ step.shortTitle }}</span>
              <span v-if="isStepSkipped(step)" class="oobe-step-item__skip">已跳过</span>
            </button>
          </template>
        </div>

        <div class="oobe-rail__foot">
          <div class="oobe-rail__progress">
            <span :style="{ width: `${railProgressPercent}%` }"></span>
          </div>
          <div class="oobe-rail__count">第 {{ stepNumber }} 步 / 共 {{ OOBE_STEPS.length }} 步</div>
        </div>
      </aside>

      <main class="oobe-panel">
        <div class="oobe-panel__progress">
          <span :style="{ width: `${panelProgressPercent}%` }"></span>
        </div>

        <header class="oobe-header">
          <div class="oobe-header__eyebrow">
            <span>第 {{ stepNumber }} 步 / 共 {{ OOBE_STEPS.length }} 步</span>
            <span class="oobe-header__dot">·</span>
            <span>{{ currentStep.phase }}</span>
            <template v-if="isFilterScreen">
              <span class="oobe-header__dot">·</span>
              <span>{{ filterSubTitle }} {{ filterSubIndex + 1 }}/4</span>
            </template>
          </div>
          <h1 class="oobe-header__title">{{ currentScreen.title }}</h1>
          <p v-if="isSearchQuestionScreen" class="oobe-header__subtitle">
            你可以<a
              href="#"
              class="oobe-header__subtitle-link"
              data-testid="oobe-open-boss-site"
              @click.prevent="openBossSite"
              >点击此处</a
            >打开BOSS直聘职位推荐页面来手动确认
          </p>
          <p v-else class="oobe-header__subtitle">{{ currentScreen.subtitle }}</p>
        </header>

        <section ref="bodyEl" class="oobe-body">
          <Transition name="oobe-step-fade" mode="out-in">
            <component
              :is="currentComponent"
              :key="currentScreenKey"
              ref="stepRef"
              @advance="advanceFromStep"
              @busy-change="stepBusy = $event"
            />
          </Transition>
        </section>

        <footer class="oobe-footer">
          <div class="oobe-footer__left">
            <el-button
              v-if="currentScreenKey === 'agreement'"
              link
              class="oobe-footer__exit"
              @click="handleExit"
            >
              不同意并退出
            </el-button>
            <template v-else-if="footerHint">
              <el-icon><InfoFilled /></el-icon>
              <span>{{ footerHint }}</span>
            </template>
          </div>
          <div class="oobe-footer__actions">
            <el-button
              v-if="showPrev"
              class="oobe-btn oobe-btn--soft"
              :disabled="busy"
              @click="prev"
            >
              <el-icon><ArrowLeft /></el-icon>
              上一步
            </el-button>
            <el-button
              v-if="showSkipOnboarding"
              class="oobe-btn oobe-btn--soft"
              :disabled="busy || skipping"
              :loading="skipping"
              data-testid="oobe-skip-onboarding"
              @click="handleSkipButtonClick"
            >
              暂不配置，直接进入主界面
            </el-button>
            <el-button
              v-if="isLlmChoiceScreen"
              class="oobe-btn oobe-btn--soft"
              :disabled="busy"
              data-testid="oobe-skip-llm-config"
              @click="skipLlmConfig"
            >
              跳过
            </el-button>
            <el-button
              v-if="!isLlmChoiceScreen"
              class="oobe-btn oobe-btn--primary"
              :disabled="!canGoNext || skipping"
              :loading="busy || stepBusy"
              data-testid="oobe-next"
              @click="next"
            >
              {{ nextLabel }}
              <el-icon v-if="currentScreenKey !== 'done'"><ArrowRight /></el-icon>
            </el-button>
          </div>
        </footer>
      </main>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { ElIcon, ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft, ArrowRight, Check, InfoFilled, Loading } from '@element-plus/icons-vue'
import iconUrl from '@renderer/../../../resources/icon.png'
import {
  OOBE_STEPS,
  countConfiguredLlmConfigs,
  findScreenIndex,
  getFilterSubIndex,
  getFilterSubTitle,
  getScreens,
  getStepIndex,
  hasAnySalaryType,
  isLlmFormValid,
  normalizeInitialLlmConfig,
  type OobeScreenKey,
  type OobeStep,
  type OobeStepKey
} from './model'
import StepWelcome from './steps/StepWelcome.vue'
import StepAgreement from './steps/StepAgreement.vue'
import StepBrowser from './steps/StepBrowser.vue'
import StepBossLogin from './steps/StepBossLogin.vue'
import StepLlmIntent from './steps/StepLlmIntent.vue'
import StepLlmConfig from './steps/StepLlmConfig.vue'
import FilterCityExp from './steps/FilterCityExp.vue'
import FilterSalary from './steps/FilterSalary.vue'
import FilterJobType from './steps/FilterJobType.vue'
import FilterMatchMode from './steps/FilterMatchMode.vue'
import StepNotSuit from './steps/StepNotSuit.vue'
import StepReview from './steps/StepReview.vue'
import StepSearch from './steps/StepSearch.vue'
import StepDone from './steps/StepDone.vue'
import { useOobeStore } from './store'
import { oobeGtag } from './analytics'
import type { OobeCloseSource } from '../../../../common/oobe-analytics'
import { OOBE_BOOT_ERROR_SCREEN, OOBE_BOOT_SCREEN, type OobeScreenSnapshot } from '../../../../common/oobe-analytics'

const store = useOobeStore()

const componentMap: Record<OobeScreenKey, Component> = {
  welcome: StepWelcome,
  agreement: StepAgreement,
  browser: StepBrowser,
  login: StepBossLogin,
  llmIntent: StepLlmIntent,
  llmConfig: StepLlmConfig,
  'filters.cityExp': FilterCityExp,
  'filters.salary': FilterSalary,
  'filters.jobType': FilterJobType,
  matchMode: FilterMatchMode,
  notSuit: StepNotSuit,
  review: StepReview,
  search: StepSearch,
  done: StepDone
}

const state = computed(() => store.state)
const loadError = ref('')
const currentScreenKey = ref<OobeScreenKey>('welcome')
const busy = ref(false)
/** 从欢迎页跳过向导；期间锁住「开始配置」，避免重复提交。 */
const skipping = ref(false)
/** 关闭确认框正在展示，避免系统关闭事件重复弹框。 */
const closeConfirming = ref(false)
/** 当前步骤内部的异步忙碌（如确认页生成 AI Prompt）；期间禁用下一步 */
const stepBusy = ref(false)
const bodyEl = ref<HTMLElement | null>(null)
const stepRef = ref<{
  beforeNext?: () => Promise<boolean>
  cancelGeneratingPrompt?: () => void
} | null>(null)

const screens = computed(() => (state.value ? getScreens(state.value) : []))
const currentScreen = computed(() => {
  return (
    screens.value.find((it) => it.key === currentScreenKey.value) ??
    screens.value[0] ?? {
      key: 'welcome' as OobeScreenKey,
      stepKey: 'welcome' as OobeStepKey,
      title: '',
      subtitle: ''
    }
  )
})
const currentStepKey = computed<OobeStepKey>(() => currentScreen.value.stepKey)
const currentStep = computed(
  () => OOBE_STEPS.find((it) => it.key === currentStepKey.value) ?? OOBE_STEPS[0]
)
const stepNumber = computed(() => getStepIndex(currentStepKey.value) + 1)
const filterSubIndex = computed(() => getFilterSubIndex(currentScreenKey.value))
const isFilterScreen = computed(() => filterSubIndex.value >= 0)
const filterSubTitle = computed(() => getFilterSubTitle(currentScreenKey.value))

const currentComponent = computed(() => componentMap[currentScreenKey.value])

/** 首次初始化成功的时间戳，用于 oobe_wizard_completed 的 duration_ms。 */
let stateReadyAt = 0

const currentSubView = computed<string | undefined>(() => {
  if (!state.value) return undefined
  if (currentScreenKey.value === 'llmConfig') return state.value.llmConfigView
  if (currentScreenKey.value === 'search') return state.value.searchView
  return undefined
})

const screenSnapshot = computed<OobeScreenSnapshot>(() => {
  if (!state.value) {
    return loadError.value ? { ...OOBE_BOOT_ERROR_SCREEN } : { ...OOBE_BOOT_SCREEN }
  }
  const stepKey = currentScreen.value.stepKey
  const snapshot: OobeScreenSnapshot = {
    screen_key: currentScreenKey.value,
    step_key: stepKey,
    step_index: getStepIndex(stepKey)
  }
  if (currentSubView.value) snapshot.sub_view = currentSubView.value
  return snapshot
})

let lastScreenEventKey = ''
watch(
  screenSnapshot,
  (snapshot) => {
    const key = JSON.stringify(snapshot)
    if (key === lastScreenEventKey) return
    lastScreenEventKey = key
    try {
      window.api?.oobe?.setCurrentScreen?.({ ...snapshot })
    } catch (err) {
      console.log('sync oobe screen failed', err)
    }
    if (!state.value) return
    const screenIndex = findScreenIndex(screens.value, currentScreenKey.value)
    oobeGtag('oobe_screen_viewed', {
      ...snapshot,
      screen_index: screenIndex >= 0 ? screenIndex : 0
    })
  },
  { immediate: true }
)

const showPrev = computed(
  () => currentScreenKey.value !== 'welcome' && currentScreenKey.value !== 'agreement'
)

/**
 * 欢迎页对所有用户提供跳过入口。老用户跳过直接进入主面板；新用户还没同意
 * 协议时，主进程在向导关闭后会补一次首启协议窗口。
 */
const showSkipOnboarding = computed(() => currentScreenKey.value === 'welcome')

/** 多模型选择页：提供「跳过」，且不展示无意义的禁用「下一步」。 */
const isLlmChoiceScreen = computed(
  () => currentScreenKey.value === 'llmConfig' && state.value?.llmConfigView === 'choice'
)

/** 搜索条件询问页：两个选项点击即执行；底部只保留禁用的「下一步」占位。 */
const isSearchQuestionScreen = computed(
  () => currentScreenKey.value === 'search' && state.value?.searchView === 'question'
)

const railProgressPercent = computed(() => ((stepNumber.value - 1) / OOBE_STEPS.length) * 100)
const panelProgressPercent = computed(() => (stepNumber.value / OOBE_STEPS.length) * 100)

const canGoNext = computed(() => {
  if (!state.value || busy.value || stepBusy.value) return false
  switch (currentScreenKey.value) {
    case 'llmIntent':
      return state.value.llmIntent !== null
    case 'llmConfig':
      return state.value.llmConfigView === 'form' && isLlmFormValid(state.value.llmConfig)
    case 'filters.salary':
      return hasAnySalaryType(state.value)
    case 'search':
      // 询问页的「下一步」只是占位，动作由上方选项按钮直接执行。
      return !isSearchQuestionScreen.value
    default:
      return true
  }
})

const nextLabel = computed(() => {
  switch (currentScreenKey.value) {
    case 'welcome':
      return '开始配置'
    case 'agreement':
      return '同意并继续'
    case 'browser': {
      if (state.value?.browser.info) return '使用这个浏览器并进入下一步'
      return state.value?.browser.skipped ? '下一步' : '跳过，稍后配置'
    }
    case 'login':
      return state.value?.cookieValid ? '下一步' : '跳过，稍后登录'
    case 'llmConfig':
      return '保存并继续'
    case 'review':
      return '保存并继续'
    case 'search':
      return isSearchQuestionScreen.value ? '请从上方选项进行选择' : '保存并完成'
    case 'done':
      return '完成'
    default:
      return '下一步'
  }
})

const footerHint = computed(() => {
  if (!state.value) return ''
  switch (currentScreenKey.value) {
    case 'browser':
      if (state.value.browser.info) return '已找到可用浏览器'
      return state.value.browser.skipped
        ? '已跳过浏览器配置'
        : '未检测到浏览器时可以跳过，稍后再配置'
    case 'login':
      return state.value.cookieValid ? '登录凭据已保存' : ''
    case 'filters.salary':
      return '至少选择一种；只设置最低薪资，上限请到主面板调整'
    case 'llmConfig':
      if (state.value.llmConfigView === 'choice') {
        return '请选择上方任一方式，或点「跳过」保留现有配置'
      }
      if (state.value.llmResetChosen) return '保存后只会保留这一份大模型配置'
      return '保存后可在后续步骤使用大模型'
    case 'review':
      if (state.value.matchType === 'ai') return '保存后继续配置搜索条件'
      return state.value.llmIntent === 'yes' && state.value.llmConfigured
        ? '保存前可以先用 AI 复核筛选条件'
        : '请确认筛选条件无误后保存'
    case 'search':
      if (state.value.searchView === 'form') {
        return '之后可以在主面板的「你想投递BOSS直聘上哪些列表里的职位？」中随时调整。'
      }
      return ''
    case 'done':
      return '配置已保存'
    default:
      return ''
  }
})

function isStepSkipped(step: OobeStep): boolean {
  if (step.key === 'agreement') return Boolean(state.value?.skipAgreement)
  if (step.key !== 'llmConfig') return false
  if (state.value?.llmIntent === 'yes') return false
  // 还没走到第 5 步时不要提前显示「已跳过」；只有用户明确选择了不用大模型才算跳过。
  return getStepIndex(currentStepKey.value) > getStepIndex('llmIntent')
}

function isStepDone(step: OobeStep): boolean {
  if (isStepSkipped(step)) return false
  return getStepIndex(step.key) < getStepIndex(currentStepKey.value)
}

function isStepClickable(step: OobeStep): boolean {
  if (!state.value) return false
  if (isStepSkipped(step)) return false
  const targetIndex = getStepIndex(step.key)
  if (targetIndex >= getStepIndex(currentStepKey.value)) return false
  return screens.value.some((it) => it.stepKey === step.key)
}

function stepItemClass(step: OobeStep): Record<string, boolean> {
  return {
    'is-current': step.key === currentStepKey.value,
    'is-done': isStepDone(step),
    'is-skipped': isStepSkipped(step),
    'is-clickable': isStepClickable(step)
  }
}

async function loadInitial(): Promise<void> {
  loadError.value = ''
  try {
    const initial = await window.api.oobe.getInitialState()
    store.initialize(initial)
    stateReadyAt = Date.now()
    currentScreenKey.value = 'welcome'
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : String(err)
    oobeGtag('oobe_wizard_load_failed', { error_code: 'init_failed' })
  }
}

function goToStep(stepKey: OobeStepKey): void {
  if (!isStepClickable(OOBE_STEPS.find((it) => it.key === stepKey) ?? OOBE_STEPS[0])) return
  const target = screens.value.find((it) => it.stepKey === stepKey)
  if (target) {
    stepRef.value?.cancelGeneratingPrompt?.()
    currentScreenKey.value = target.key
  }
}

/** 完成向导：通知主进程后由主进程关闭本窗口，主窗口继续进入主面板。 */
function finishWizard(): void {
  if (state.value) state.value.oobeCompleted = true
  window.api.oobe.finishWizard()
}

/**
 * 跳过向导：只写完成标志，不改动任何配置，然后正常关闭窗口。
 * 老用户（协议已同意）由 `pre-enter-setting-ui` 直接放行；新用户仍会
 * 收到一次首启协议窗口。不发送 `oobe:completed`，避免误提示「配置已更新」。
 */
async function skipOnboarding(source: OobeCloseSource): Promise<void> {
  if (busy.value || skipping.value) return
  skipping.value = true
  try {
    await window.api.oobe.complete()
    oobeGtag('oobe_skipped', {
      source,
      screen_key: 'welcome',
      step_key: 'welcome',
      step_index: getStepIndex('welcome')
    })
    closeWizard({ completed: true })
  } catch (err) {
    skipping.value = false
    ElMessage.error({
      message: `暂时无法跳过向导：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  }
}

/**
 * 欢迎页关闭向导前统一确认：点「暂不配置」与系统关闭按钮走同一个确认框。
 * 确认后写完成标志并关闭窗口；取消则留在欢迎页。
 * source 区分入口：窗口右上角关闭按钮由主进程上报 close_clicked，按钮入口在渲染层上报。
 */
async function requestCloseWizard(source: OobeCloseSource): Promise<void> {
  if (busy.value || skipping.value || closeConfirming.value) return
  closeConfirming.value = true
  try {
    await ElMessageBox.confirm(
      '关闭此向导将会到主界面，之后你可以通过主界面左侧导航“配置向导”重新打开本向导。',
      '你确认要关闭此向导吗？',
      {
        confirmButtonText: '确认',
        cancelButtonText: '取消',
        showClose: false,
        closeOnClickModal: false,
        closeOnPressEscape: false
      }
    )
  } catch {
    closeConfirming.value = false
    oobeGtag('oobe_close_confirm_cancelled', {
      source,
      screen_key: 'welcome',
      step_key: 'welcome',
      step_index: getStepIndex('welcome')
    })
    return
  }
  closeConfirming.value = false
  await skipOnboarding(source)
}

async function handleSkipButtonClick(): Promise<void> {
  if (busy.value || skipping.value || closeConfirming.value) return
  oobeGtag('oobe_close_clicked', {
    source: 'cancel_button',
    ...screenSnapshot.value
  })
  await requestCloseWizard('cancel_button')
}

function handleLoadErrorClose(): void {
  oobeGtag('oobe_close_clicked', {
    source: 'cancel_button',
    ...screenSnapshot.value
  })
  closeWizard()
}

function closeWizard(options?: { completed?: boolean }): void {
  window.api.oobe.closeWizard(options)
}

/** 步骤内部完成动作后主动前进（例如从向导打开配置窗口，保存/取消后继续）。 */
function advanceFromStep(): void {
  if (!state.value || busy.value) return
  const list = getScreens(state.value)
  const index = findScreenIndex(list, currentScreenKey.value)
  if (index >= 0 && index < list.length - 1) {
    currentScreenKey.value = list[index + 1].key
  }
}

/** 多模型选择页「跳过」：保留现有 llm.json，丢弃向导草稿并继续。 */
async function skipLlmConfig(): Promise<void> {
  const current = state.value
  if (!current || busy.value) return
  busy.value = true
  try {
    const initial = await window.api.oobe.getInitialState()
    current.llmConfigured = initial.llmConfigured === true
    current.llmConfigCount = countConfiguredLlmConfigs(initial.llmConfigList)
    current.llmConfig = normalizeInitialLlmConfig(initial.llmConfigList)
    current.llmConfigChoiceRequired = current.llmConfigCount > 1
    current.llmConfigView = current.llmConfigChoiceRequired ? 'choice' : 'form'
    current.llmResetChosen = false
    if (!current.llmConfigured) current.matchType = 'regex'

    const list = getScreens(current)
    const index = findScreenIndex(list, currentScreenKey.value)
    if (index >= 0 && index < list.length - 1) {
      currentScreenKey.value = list[index + 1].key
      oobeGtag('oobe_llm_skipped')
    }
  } catch (err) {
    ElMessage.error({
      message: `跳过失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  } finally {
    busy.value = false
  }
}

async function next(): Promise<void> {
  if (!state.value || !canGoNext.value || busy.value) return
  if (currentScreenKey.value === 'done') {
    oobeGtag('oobe_wizard_completed', {
      match_type: state.value.matchType,
      llm_intent: state.value.llmIntent ?? 'unset',
      search_intent: state.value.searchIntent ?? 'unset',
      duration_ms: Math.max(0, Date.now() - stateReadyAt)
    })
    finishWizard()
    return
  }
  busy.value = true
  try {
    const beforeNext = stepRef.value?.beforeNext
    if (typeof beforeNext === 'function') {
      const ok = await beforeNext()
      if (!ok) return
    }
    if (currentScreenKey.value === 'login' && !state.value.cookieValid) {
      oobeGtag('oobe_login_skipped')
    }
    const list = getScreens(state.value)
    const index = findScreenIndex(list, currentScreenKey.value)
    if (index >= 0 && index < list.length - 1) {
      currentScreenKey.value = list[index + 1].key
    }
  } finally {
    busy.value = false
  }
}

function prev(): void {
  if (!state.value || busy.value) return
  // 确认页可能在后台生成 Prompt；离开前立即中止，别等组件卸载
  stepRef.value?.cancelGeneratingPrompt?.()
  // 配置大模型步骤内部：表单后退先回到选择页。放在 index 判断而不是依赖
  // 动态组件的 ref——Transition out-in 期间 ref 可能短暂为 null，会漏掉这次后退。
  if (
    currentScreenKey.value === 'llmConfig' &&
    state.value.llmConfigView === 'form' &&
    state.value.llmConfigChoiceRequired
  ) {
    state.value.llmConfigView = 'choice'
    return
  }
  // 搜索条件步骤内部：表单后退先回到询问视图（保留「是」的选择）。
  if (currentScreenKey.value === 'search' && state.value.searchView === 'form') {
    state.value.searchView = 'question'
    return
  }
  const list = getScreens(state.value)
  const index = findScreenIndex(list, currentScreenKey.value)
  if (index > 0) {
    currentScreenKey.value = list[index - 1].key
  }
}

/** 使用用户配置的浏览器（带 BOSS 登录凭据）打开职位推荐页。 */
async function openBossSite(): Promise<void> {
  oobeGtag('oobe_open_boss_site_clicked')
  try {
    await window.electron.ipcRenderer.invoke('open-site-with-boss-cookie', {
      url: 'https://www.zhipin.com/web/geek/jobs'
    })
  } catch (err) {
    ElMessage.error({
      message: `打开 BOSS 直聘失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  }
}

async function handleExit(): Promise<void> {
  try {
    await window.api.oobe.exitApp()
  } catch (err) {
    ElMessage.error({
      message: `退出失败：${err instanceof Error ? err.message : String(err)}`,
      grouping: true
    })
  }
}

watch(
  currentScreenKey,
  async () => {
    stepBusy.value = false
    await nextTick()
    bodyEl.value?.scrollTo({ top: 0 })
  },
  { flush: 'post' }
)

// 从左侧导航再次进入时，Pinia 里可能还留着上一次的草稿；在首次渲染前清掉。
store.reset()
currentScreenKey.value = 'welcome'

// 系统关闭按钮在欢迎页要确认；离开欢迎页后由主进程直接放行。
watch(
  currentScreenKey,
  (key) => {
    window.api.oobe.setCloseGuard(key === 'welcome')
  },
  { immediate: true }
)

const unsubscribeCloseRequested = window.api.oobe.onCloseRequested(() => {
  void requestCloseWizard('window_close')
})
onBeforeUnmount(unsubscribeCloseRequested)

onMounted(() => {
  void loadInitial()
})
</script>

<style lang="scss" src="./oobe.scss"></style>
