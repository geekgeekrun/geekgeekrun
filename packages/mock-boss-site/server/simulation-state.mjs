/**
 * 模拟运行状态：预览页只读进度浮窗与筛选预览共用。
 *
 * 状态只存在于本地 mock 服务进程中；主进程通过 `/mock/simulation-state` 置位，
 * worker 通过 `/mock/simulation-progress` 上报计数。服务退出即丢失，不做持久化。
 */

export const SIMULATION_PROGRESS_KEYS = [
  'evaluating',
  'pending',
  'completed',
  'total',
  'cached',
  'fresh'
]

export const EMPTY_SIMULATION_PROGRESS = Object.freeze({
  evaluating: 0,
  pending: 0,
  completed: 0,
  total: 0,
  cached: 0,
  fresh: 0
})

export const simulationState = {
  running: false,
  progress: { ...EMPTY_SIMULATION_PROGRESS }
}

export function resetSimulationProgress() {
  simulationState.progress = { ...EMPTY_SIMULATION_PROGRESS }
}

export function setSimulationRunning(running) {
  const next = Boolean(running)
  // 新一轮开始时清零，避免上一轮的最终快照被误读成本轮进度
  if (next && !simulationState.running) resetSimulationProgress()
  simulationState.running = next
}

/**
 * 只接受完整、非负整数且满足两个不变量的快照：
 * 共 = 已完成 + 正在评估 + 待评估；已完成 = 来自缓存 + 全新评估。
 */
export function parseSimulationProgress(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  for (const key of SIMULATION_PROGRESS_KEYS) {
    if (!Number.isInteger(value[key]) || value[key] < 0) return null
  }
  if (value.total !== value.completed + value.evaluating + value.pending) return null
  if (value.completed !== value.cached + value.fresh) return null
  return Object.fromEntries(SIMULATION_PROGRESS_KEYS.map((key) => [key, value[key]]))
}

export function setSimulationProgress(progress) {
  const parsed = parseSimulationProgress(progress)
  if (!parsed) return false
  simulationState.progress = parsed
  return true
}
