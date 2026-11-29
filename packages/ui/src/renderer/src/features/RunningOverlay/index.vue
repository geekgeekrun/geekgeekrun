<template>
  <el-dialog
    modal-class="running-overlay__modal"
    :model-value="isDialogVisible"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :show-close="false"
    width="400px"
    @closed="fillEmptySteps"
  >
    <div flex flex-col flex-items-center>
      <div class="dialog-header" w-full>
        <div
          h160px
          w-full
          :style="{
            backgroundImage: 'linear-gradient(#666, #666)'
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
              pt4px
              pb4px
            >
              <div>
                <span v-if="item.status === 'todo'">🕐</span>
                <span v-if="item.status === 'pending'" class="step-icon-pending">👉</span>
                <span v-if="item.status === 'fulfilled'">✅</span>
                <span v-if="item.status === 'skipped'">⏭️</span>
                <span v-if="item.status === 'rejected'">⛔️</span>
              </div>
              <span ml8px>{{ item.describe }}</span>
            </li>
          </ul>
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
  },
  {
    immediate: true
  }
)

watch(
  () => taskManagerStore.runningTasks,
  () => {
    applyRuntimeStepStatus()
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

function messageHandler(ev, { data }) {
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

.el-overlay.running-overlay__modal {
  position: absolute;
  width: 100%;
  height: 100%;
  backdrop-filter: blur(3px);

  background-color: transparent;
  background-image: radial-gradient(transparent 1px, #fff 1px);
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
