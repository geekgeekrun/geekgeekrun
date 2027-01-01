<template>
  <el-dialog
    modal-class="running-overlay__modal"
    :model-value="isDialogVisible"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :show-close="false"
    width="440px"
    @closed="fillEmptySteps"
  >
    <div flex flex-col flex-items-center>
      <div class="dialog-header" w-full>
        <div
          h160px
          w-full
          :style="{
            backgroundImage:
              'linear-gradient(var(--app-skeleton-color), var(--app-skeleton-color))'
          }"
        ></div>
      </div>
      <div class="dialog-main" w-full mt--20px>
        <!-- v-if="stepsForRender.some(it => ['todo', 'pending', 'rejected'].includes(it.status))" -->
        <div>
          <ul m0 pl0>
            <li
              v-for="(item, index) in stepsForRender"
              :key="index"
              list-style-none
              flex
              justify-start
              items-center
              pt4px
              pb4px
            >
              <div class="step-icon-col">
                <span v-if="item.status === 'todo'">🕐</span>
                <span v-if="item.status === 'pending'" class="step-icon-pending">👉</span>
                <span v-if="item.status === 'fulfilled'">✅</span>
                <span v-if="item.status === 'skipped'">⏭️</span>
                <span v-if="item.status === 'rejected'">⛔️</span>
              </div>
              <span ml8px>{{ item.describe }}</span>
              <div
                v-if="item.id === RUNNING_STEP_ID && sageTimeUi"
                class="sage-time-inline"
              >
                <span class="sage-time-inline__text">{{ sageTimeUi.text }}</span>
                <el-button
                  v-if="sageTimeUi.phase === 'saging'"
                  class="sage-time-inline__button"
                  type="primary"
                  size="small"
                  :loading="skipSageTimeLoading"
                  @click="handleSkipSageTime"
                >
                  立即结束
                </el-button>
              </div>
            </li>
          </ul>
        </div>
        <div v-if="sageTimeUi" class="sage-time-progress-row">
          <el-progress
            class="sage-time-progress"
            :percentage="sageTimeUi.percent"
            :color="sageTimeUi.color"
            :stroke-width="4"
            :show-text="false"
            stroke-linecap="butt"
          />
        </div>
        <div flex justify-between items-center w-full>
          <div>
            <!-- 退出原因（P3）：daemon 广播 worker-exited 时带 reason，直接呈现
                 「为什么退出」的带上下文说明；不再让用户面对一个要查表的数字。 -->
            <div v-if="exitReasonText" class="exit-reason-text">
              {{ exitReasonText }}
            </div>
          </div>
          <div>
            <slot name="op-buttons" :current-running-status="currentRunningStatus" />
          </div>
        </div>
      </div>
    </div>
  </el-dialog>
</template>

<script lang="ts" setup>
import { useTaskManagerStore } from '@renderer/store'
import { getAutoStartChatSteps } from '../../../../common/prerequisite-step-by-step-check'
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  RUNNING_STATUS_ENUM
} from '../../../../common/enums/auto-start-chat'
import {
  SAGE_TIME_STATE_MESSAGE_TYPE,
  type SageTimeState
} from '../../../../common/enums/sage-time'
import { gtagRenderer } from '@renderer/utils/gtag'
import { isNormalWorkerExit } from '@renderer/utils/worker-exit'
const props = defineProps({
  workerId: {
    type: String
  },
  runRecordId: {
    type: Number
  }
})
const taskManagerStore = useTaskManagerStore()
const runningTaskInfo = computed(() => {
  return taskManagerStore.runningTasks?.find((it) => {
    return it.workerId === props.workerId
  })
})
const RUNNING_STEP_ID = 'run-auto-chat'

/** 前置检查 + 「运行自动开聊」本身：运行状态也是步骤之一 */
function allSteps() {
  return [...getAutoStartChatSteps(), { id: RUNNING_STEP_ID, describe: '运行自动开聊' }].map(
    (it) => ({ ...it, status: 'todo' })
  )
}

const steps = ref([])
const stepsForRender = computed(() => {
  const clonedSteps = JSON.parse(JSON.stringify(steps.value))
  const prerequisiteSteps = clonedSteps.filter((it) => it.id !== RUNNING_STEP_ID)
  const hasRejectedPrerequisite = prerequisiteSteps.some((it) => it.status === 'rejected')
  if (!hasRejectedPrerequisite) {
    // 「已跳过」也算已处理：否则它会被下面的推进逻辑覆盖回进行中
    const lastSettledIndex = prerequisiteSteps.findLastIndex(
      (it) => it.status === 'fulfilled' || it.status === 'skipped'
    )
    const nextStep = prerequisiteSteps[lastSettledIndex + 1]
    if (nextStep && nextStep.status === 'todo') {
      nextStep.status = 'pending'
    }
  }
  // 运行步骤的状态来自运行状态：运行中 👉、正常退出 ✅、异常退出 ⛔️
  const runningStep = clonedSteps.find((it) => it.id === RUNNING_STEP_ID)
  if (runningStep) {
    if (currentRunningStatus.value === RUNNING_STATUS_ENUM.ERROR_EXITED) {
      runningStep.status = 'rejected'
    } else if (currentRunningStatus.value === RUNNING_STATUS_ENUM.NORMAL_EXITED) {
      runningStep.status = 'fulfilled'
    } else {
      const prerequisitesSettled = prerequisiteSteps.every(
        (it) => it.status !== 'todo' && it.status !== 'pending'
      )
      runningStep.status = prerequisitesSettled ? 'pending' : 'todo'
    }
  }
  return clonedSteps
})
const currentRunningStatus = ref(RUNNING_STATUS_ENUM.RUNNING)

/**
 * 摸鱼模式的运行状态。
 *
 * worker 在计数/进入/退出时推送（`SAGE_TIME_STATE_MESSAGE_TYPE`）；界面自己按秒
 * 重算倒计时，所以 worker 不需要每秒推送。未启用摸鱼模式时 worker 什么都不推，
 * 这里保持 null，界面上不出现任何摸鱼信息。
 */
const sageTimeState = ref<SageTimeState | null>(null)
const skipSageTimeLoading = ref(false)
const now = ref(Date.now())
const nowTimer = setInterval(() => {
  now.value = Date.now()
}, 1000)
onUnmounted(() => clearInterval(nowTimer))

const SAGE_TIME_BAR_COLOR = {
  counting: '#f0a020',
  saging: '#22a6e0'
} as const

const sageTimeUi = computed(() => {
  const state = sageTimeState.value
  if (!state || state.enabled !== true) {
    return null
  }
  // 运行结束后直接消失（遮罩本身仍保留，用于呈现退出原因）
  if (currentRunningStatus.value !== RUNNING_STATUS_ENUM.RUNNING) {
    return null
  }

  if (state.phase === 'saging') {
    const endAt = Number(state.sageTimeEndAt)
    if (!Number.isFinite(endAt)) {
      return null
    }
    const totalMs = Math.max(
      1,
      Number(state.pauseMs) || (Number(state.pauseMinute) || 0) * 60 * 1000
    )
    const remainingMs = Math.max(0, endAt - now.value)
    return {
      phase: 'saging' as const,
      text: `${Math.ceil(remainingMs / 1000)}秒后结束摸鱼模式`,
      percent: Math.min(100, (remainingMs / totalMs) * 100),
      color: SAGE_TIME_BAR_COLOR.saging
    }
  }

  const opTimes = Number(state.opTimes)
  if (!Number.isFinite(opTimes) || opTimes <= 0) {
    return null
  }
  const recordedOpCount = Math.max(0, Number(state.recordedOpCount) || 0)
  return {
    phase: 'counting' as const,
    text: `${Math.max(1, opTimes - recordedOpCount)}次请求后进入摸鱼模式`,
    percent: Math.min(100, (recordedOpCount / opTimes) * 100),
    color: SAGE_TIME_BAR_COLOR.counting
  }
})

/**
 * 退出原因的带上下文说明（P3：daemon 随 worker-exited 广播出 reason）。
 *
 * 渲染成红色，所以**只在运行过程中确实出现问题时才有值**：
 * - 每次开始运行都要先清掉（见 `resetRunState`）——它是上一次运行遗留下来的，不是这一次的；
 * - 只有异常退出才写入——用户主动停止、正常退出都不是问题，不该用红字提醒。
 */
const exitReasonText = ref('')

/** 回到「刚开始运行」的状态：运行状态回到 RUNNING，红色的退出原因行隐藏 */
function resetRunState() {
  currentRunningStatus.value = RUNNING_STATUS_ENUM.RUNNING
  exitReasonText.value = ''
}

function fillEmptySteps() {
  steps.value = allSteps()
  resetRunState()
  // 上一次运行遗留的摸鱼状态不能带进下一次运行
  sageTimeState.value = null
}

/** 从任务运行态快照恢复摸鱼状态（界面重新挂载 / 中途切回页面时） */
function applyRuntimeSageTimeState() {
  const task = runningTaskInfo.value as
    | { runtimeStorage?: { sageTime?: unknown } }
    | null
    | undefined
  const saved = task?.runtimeStorage?.sageTime
  if (saved && typeof saved === 'object') {
    sageTimeState.value = saved as SageTimeState
  }
}

function applyRuntimeStepStatus() {
  const task = runningTaskInfo.value
  if (!task?.runtimeStorage?.stepStatusMapByStepId) {
    return
  }
  const stepMap = task.runtimeStorage.stepStatusMapByStepId
  steps.value = allSteps().map((step) => {
    const saved = stepMap[step.id]
    // 没有记录的步骤回落为「待办」。`getAutoStartChatSteps()` 本身不带 status，
    // 原来直接 `return step` 会让这些步骤连图标都没有——此前这条分支从不执行
    // （runtimeStorage 根本没进投影），所以一直没人看见。
    if (!saved || !saved.step) {
      return step
    }
    return {
      ...step,
      status: saved.step.status
    }
  })
}

watch(
  () => props.runRecordId,
  () => {
    fillEmptySteps()
    applyRuntimeStepStatus()
    applyRuntimeSageTimeState()
  },
  {
    immediate: true
  }
)

watch(
  () => taskManagerStore.runningTasks,
  () => {
    applyRuntimeStepStatus()
    applyRuntimeSageTimeState()
  },
  { deep: true }
)
watch(
  () => stepsForRender.value,
  (v) => {
    const rejectedItems = v?.filter((it) => it.status === 'rejected')
    if (!rejectedItems.length) {
      return
    }
    gtagRenderer('running_overlay_rejected', {
      stepId: rejectedItems.map((it) => it.id).join(','),
      workerId: props.workerId
    })
  },
  { deep: true }
)

const { ipcRenderer } = electron
/**
 * 比较两边的 runRecordId。
 *
 * worker 侧的值来自 `minimist`，是字符串（"7"）；界面侧可能是数字（7）
 * 或 null。直接 `!==` 会让所有实时步骤消息都被误判成「别的运行」而丢弃，
 * 此前只是靠 2 秒一次的快照轮询把进度补回来，才没被发现。
 */
function isSameRunRecord(a: unknown, b: unknown): boolean {
  const normalize = (value: unknown) => {
    if (value === null || value === undefined || value === '') return null
    const num = Number(value)
    return Number.isFinite(num) ? num : null
  }
  return normalize(a) === normalize(b)
}

function messageHandler(ev, message) {
  const { data } = message
  // 每个遮罩只认自己这个 worker 的消息（两个配置页、以及可能存在的模拟运行
  // 共用同一个转发通道）
  if (message.workerId !== props.workerId) {
    return
  }
  if (data?.type === SAGE_TIME_STATE_MESSAGE_TYPE) {
    if (data.state && typeof data.state === 'object') {
      sageTimeState.value = data.state
    }
    return
  }
  if (
    data.type !== 'prerequisite-step-by-step-check' ||
    !isSameRunRecord(data.runRecordId, props.runRecordId)
  ) {
    return
  }
  const { id: stepId, status: stepStatus } = data.step
  const targetStep = steps.value.find((it) => it.id === stepId)
  if (!targetStep) {
    return
  }
  targetStep.status = stepStatus
}
const unListenMessage = ipcRenderer.on('worker-to-gui-message', messageHandler)
onUnmounted(unListenMessage)

/**
 * 摸鱼倒计时里的「立即结束」。
 *
 * 只向主进程发一个请求标记：真正的提前退出由 worker 在暂停期间轮询到之后完成，
 * 界面在拿到 worker 推送的下一条状态前保持原倒计时（约 1 秒内）。
 */
async function handleSkipSageTime() {
  if (skipSageTimeLoading.value) {
    return
  }
  skipSageTimeLoading.value = true
  try {
    await ipcRenderer.invoke('skip-sage-time', {
      workerId: props.workerId
    })
  } catch (err) {
    console.error('[RunningOverlay] 请求立即结束摸鱼失败', err)
  } finally {
    skipSageTimeLoading.value = false
  }
}

const isDialogVisible = ref(false)
const show = () => {
  // 每次开始运行都先隐藏上一次遗留的红色文本，直到这一次确实出现问题再显示。
  // 不能只靠 closed 事件（fillEmptySteps）：在关闭动画期间又 show 时它可能不触发，
  // 而「用户停止后马上再开始」恰好就是这个时序。
  resetRunState()
  isDialogVisible.value = true
}
const hide = () => {
  isDialogVisible.value = false
}
watch(
  () => isDialogVisible.value,
  (newVal) => {
    if (!newVal) {
      gtagRenderer('running_overlay_shown')
    } else {
      gtagRenderer('running_overlay_hidden')
    }
  }
)
defineExpose({
  show,
  hide
})
ipcRenderer.on('worker-exited', (ev, payload) => {
  const { workerId, code, reason, restarting } = payload
  if (
    workerId !== props.workerId
    // || runRecordId !== props.runRecordId
  ) {
    return
  }
  // 守护进程会立刻把这个 worker 重新拉起来（崩溃重启）：这次退出不是终态，
  // 遮罩不该变成「程序已异常退出」。重新注册后 taskId 会变，界面会重新接管。
  if (restarting) {
    return
  }
  const isNormalExit = isNormalWorkerExit({ code, reason })
  // P3：呈现退出原因的带上下文说明（reason.message），有 detail 时附上。
  // 旧数字码只用于区分正常/异常，不再作为面向用户的展示内容。
  //
  // 只有**异常**退出才显示：红色文本表示「出了问题」。用户主动停止、正常退出都不是问题——
  // 此前「用户主动停止」也被写进来，于是下一次开始运行时它还挂在运行浮层里。
  if (!isNormalExit && reason?.message) {
    exitReasonText.value = reason.detail
      ? `${reason.message}（${typeof reason.detail === 'string' ? reason.detail : JSON.stringify(reason.detail)}）`
      : reason.message
  } else {
    exitReasonText.value = ''
  }
  if (!isNormalExit) {
    currentRunningStatus.value = RUNNING_STATUS_ENUM.ERROR_EXITED
    gtagRenderer('running_overlay_error_exited', {
      exitCode: code,
      workerId: props.workerId,
      exitReasonCode: reason?.code ?? null
    })
  } else {
    currentRunningStatus.value = RUNNING_STATUS_ENUM.NORMAL_EXITED
    gtagRenderer('running_overlay_normal_exited', {
      exitCode: code,
      workerId: props.workerId,
      exitReasonCode: reason?.code ?? null
    })
  }
})
</script>

<style lang="scss">
/* 进行中的步骤：放大缩小 + 左右平移，提示当前正在处理这一步 */
.step-icon-pending {
  display: inline-block;
  animation: step-icon-pending 1.2s ease-in-out infinite;
}

@keyframes step-icon-pending {
  0%,
  100% {
    transform: translateX(-2px) scale(0.95);
  }
  50% {
    transform: translateX(4px) scale(1.2);
  }
}

/* 步骤图标列固定宽度：各行文字、以及摸鱼进度条的左端都从这里之后开始 */
.step-icon-col {
  width: 20px;
  flex: none;
}

/* 摸鱼模式：进度文案紧跟在「运行自动开聊」这一步右侧 */
.sage-time-inline {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 12px;
}

.sage-time-inline__text {
  white-space: nowrap;
}

/* 与步骤文字左对齐：图标列 20px + 文字前的 8px 间距 */
.sage-time-progress-row {
  padding-left: 28px;
  margin: 2px 0 18px;
}

.sage-time-progress {
  width: 100%;
}

/* el-progress 默认的轨道偏浅，按设计稿用中性灰 */
.sage-time-progress .el-progress-bar__outer {
  background-color: var(--app-progress-track-color);
}

.el-overlay.running-overlay__modal {
  position: absolute;
  width: 100%;
  height: 100%;
  backdrop-filter: blur(3px);

  background-color: transparent;
  background-image: radial-gradient(transparent 1px, var(--el-bg-color) 1px);
  background-size: 4px 4px;

  .el-overlay-dialog {
    position: absolute;
    pointer-events: all;
  }
  .el-dialog {
    margin: 0;
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    .el-dialog__header {
      display: none;
    }
    .el-dialog__body {
      // overflow: hidden;
    }
    .dialog-header {
      display: none;
      // display: flex;
      // justify-content: center;
      // border-radius: 20px 20px 0 0;
      // overflow: hidden;
    }
    background-color: transparent;
    box-shadow: none;
    padding: 0;
    border-radius: 0;
    .dialog-main {
      box-sizing: border-box;
      background: var(--el-dialog-bg-color);
      box-shadow: var(--el-dialog-box-shadow);
      padding: var(--el-dialog-padding-primary);
      //border-radius: 0 0 20px 20px;
      border-radius: 20px;
      .exit-reason-text {
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--el-color-danger);
        word-break: break-all;
      }
    }
  }
}
</style>
