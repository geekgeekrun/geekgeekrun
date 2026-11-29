import { computed, watch, type Ref } from 'vue'
import { useTaskManagerStore } from '../store'

/**
 * 让配置页接管「不是本页启动的」运行中任务（典型来源：MCP / 定时任务 / 同机另一个窗口）。
 *
 * 此前配置页只在两种时机打开运行遮罩：用户自己点「开始」、或页面挂载时发现
 * 同名 worker。任务在页面已经挂载之后被外部启动时，2 秒一次的任务轮询虽然把
 * worker 拉进了 store，却没有任何逻辑据此打开遮罩——用户看到的就是「任务在跑，
 * 界面什么也没发生」。
 *
 * 这里只做三件事：
 *  1. 轮询里出现匹配 worker 时，打开运行遮罩（同一个 taskId 只打开一次，
 *     避免反复 show 把进度/退出态重置）；
 *  2. 从 `runtimeStorage.stepStatusMapByStepId` 里恢复 runRecordId，
 *     供遮罩按运行记录过滤前置步骤消息、供页面结束后回看记录；
 *  3. 任务消失（被停止/退出）时不做隐藏——退出态由 worker-exited 呈现，
 *     遮罩上本来就有「关闭」按钮。
 */

export interface RunningTaskSnapshot {
  workerId?: string
  taskId?: string
  runtimeStorage?: {
    stepStatusMapByStepId?: Record<string, { runRecordId?: unknown } | undefined>
  }
}

export interface RunningOverlayExposed {
  show?: () => void
  hide?: () => void
}

/**
 * 从运行态快照里取 runRecordId。
 *
 * worker 侧的值来自 `minimist`（字符串），界面期望数字，所以统一转成数字。
 * 早先的取值只看 `Object.values(map)[0]`：第一条步骤没有带 runRecordId 时
 * 就永远恢复不出来。这里遍历全部步骤，取第一个有效值。
 */
export function resolveRunRecordId(task?: RunningTaskSnapshot | null): number | null {
  const stepMap = task?.runtimeStorage?.stepStatusMapByStepId
  if (!stepMap || typeof stepMap !== 'object') {
    return null
  }
  for (const entry of Object.values(stepMap)) {
    const value = Number((entry as { runRecordId?: unknown } | undefined)?.runRecordId)
    if (Number.isInteger(value) && value > 0) {
      return value
    }
  }
  return null
}

export function useRunningTaskAdoption({
  workerId,
  runRecordId,
  overlayRef
}: {
  workerId: string
  runRecordId: Ref<number | null>
  overlayRef: Ref<RunningOverlayExposed | null>
}) {
  const taskManagerStore = useTaskManagerStore()
  const runningTask = computed<RunningTaskSnapshot | null>(() => {
    const workers = taskManagerStore.runningTasks as RunningTaskSnapshot[] | undefined
    return workers?.find((it) => it?.workerId === workerId) ?? null
  })

  /** 已经为哪个 task 打开过遮罩；不随 2 秒轮询重复 show */
  let adoptedTaskId: string | null = null

  function adopt(task: RunningTaskSnapshot | null) {
    if (!task) {
      return
    }

    const restoredRunRecordId = resolveRunRecordId(task)
    if (restoredRunRecordId !== null && runRecordId.value !== restoredRunRecordId) {
      runRecordId.value = restoredRunRecordId
    }

    // 组件还没挂载：等下一次轮询（store 每 2 秒刷新一次，watcher 会再触发）
    if (!overlayRef.value) {
      return
    }

    const taskId = typeof task.taskId === 'string' ? task.taskId : workerId
    if (adoptedTaskId === taskId) {
      return
    }
    adoptedTaskId = taskId

    // 同一个 taskId 只 show 一次：2 秒轮询会反复替换 store 里的任务数组，
    // 每轮都 show 会把已经呈现的退出态/步骤重置回「运行中」。新 taskId
    // （新一次运行，或崩溃后的重启）则应当重新从运行中开始。
    // 用户自己点「开始」时遮罩已经打开，这次重复 show 只是把初始状态再置一次，
    // 不会影响已有进度。
    overlayRef.value.show?.()
  }

  watch(runningTask, adopt, { immediate: true })

  return { runningTask }
}
