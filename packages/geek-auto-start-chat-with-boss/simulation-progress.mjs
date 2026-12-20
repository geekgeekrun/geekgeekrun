/**
 * 模拟运行的 AI 评估进度上报。
 *
 * 只在主进程注入 `GEEKGEEKRUN_SIMULATION_PROGRESS_URL` 时启用；真实运行不创建
 * 可用的上报器。计数以职位为单位：
 *   共 = 已完成 + 正在评估 + 待评估
 *   已完成 = 来自缓存 + 全新评估
 *
 * 上报失败只记录日志，不参与判定与页面操作的控制流。
 */
export const SIMULATION_PROGRESS_URL_ENV = 'GEEKGEEKRUN_SIMULATION_PROGRESS_URL'

export function createSimulationProgressReporter({
  url = process.env[SIMULATION_PROGRESS_URL_ENV],
  fetchImpl = globalThis.fetch,
  logger = console,
  throttleMs = 250,
  now = () => Date.now()
} = {}) {
  const target = typeof url === 'string' ? url.trim() : ''
  const counts = {
    evaluating: 0,
    pending: 0,
    completed: 0,
    total: 0,
    cached: 0,
    fresh: 0
  }
  const seenJobIds = new Set()
  const pendingJobIds = new Set()
  const evaluatingJobIds = new Set()
  const completedJobIds = new Set()
  /** 本次运行中至少发起过一次真实模型请求的职位 */
  const freshJobIds = new Set()

  let timer = null
  let lastSentAt = 0
  let lastSentKey = ''
  let disposed = false

  function snapshot() {
    return { ...counts }
  }

  function ensureSeen(jobId) {
    if (seenJobIds.has(jobId)) return
    seenJobIds.add(jobId)
    counts.total += 1
  }

  function emit() {
    void send(false)
  }

  function send(force) {
    if (!target || disposed) return Promise.resolve()
    const payload = snapshot()
    const key = JSON.stringify(payload)
    if (!force && key === lastSentKey) return Promise.resolve()
    if (!force && now() - lastSentAt < throttleMs) {
      schedule()
      return Promise.resolve()
    }
    lastSentAt = now()
    lastSentKey = key
    return Promise.resolve()
      .then(() =>
        fetchImpl(target, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: key
        })
      )
      .then((response) => {
        if (response && response.ok === false) {
          logger?.warn?.(`[simulation-progress] 上报失败：HTTP ${response.status}`)
        }
      })
      .catch((err) => {
        logger?.warn?.(
          `[simulation-progress] 上报失败：${err instanceof Error ? err.message : err}`
        )
      })
  }

  function schedule() {
    if (timer || !target || disposed) return
    const delay = Math.max(0, throttleMs - (now() - lastSentAt))
    timer = setTimeout(() => {
      timer = null
      void send(true)
    }, delay)
    timer.unref?.()
  }

  return {
    enabled: Boolean(target),
    snapshot,
    /** 列表加载出新职位：计入总量与待评估 */
    discover(jobIds = []) {
      let changed = false
      for (const raw of jobIds) {
        const jobId = String(raw ?? '')
        if (!jobId || seenJobIds.has(jobId)) continue
        seenJobIds.add(jobId)
        pendingJobIds.add(jobId)
        counts.total += 1
        counts.pending += 1
        changed = true
      }
      if (changed) emit()
    },
    /** 一批职位已提交给模型：待评估 -> 正在评估 */
    startList(jobIds = []) {
      let changed = false
      for (const raw of jobIds) {
        const jobId = String(raw ?? '')
        if (!jobId || completedJobIds.has(jobId) || evaluatingJobIds.has(jobId)) continue
        ensureSeen(jobId)
        if (pendingJobIds.delete(jobId)) counts.pending -= 1
        evaluatingJobIds.add(jobId)
        counts.evaluating += 1
        changed = true
      }
      if (changed) emit()
    },
    /**
     * 列表判定完成。
     * match 只完成列表粗筛，仍要等详情判定，所以回到待评估；
     * mismatch/unknown 已是最终判定，直接计入已完成。
     */
    finishList(entries = []) {
      let changed = false
      for (const entry of entries) {
        const jobId = String(entry?.jobId ?? '')
        if (!jobId) continue
        ensureSeen(jobId)
        if (evaluatingJobIds.delete(jobId)) counts.evaluating -= 1
        const source = entry?.source === 'fresh' ? 'fresh' : 'cache'
        if (entry?.decision?.status === 'match') {
          if (!completedJobIds.has(jobId) && !pendingJobIds.has(jobId)) {
            pendingJobIds.add(jobId)
            counts.pending += 1
          }
          if (source === 'fresh') freshJobIds.add(jobId)
        } else if (!completedJobIds.has(jobId)) {
          completedJobIds.add(jobId)
          pendingJobIds.delete(jobId)
          counts.completed += 1
          if (source === 'fresh' || freshJobIds.has(jobId)) counts.fresh += 1
          else counts.cached += 1
          freshJobIds.delete(jobId)
        }
        changed = true
      }
      if (changed) emit()
    },
    /** 列表请求失败：正在评估退回待评估（worker 随后退出，进度不再展示） */
    abortList(jobIds = []) {
      let changed = false
      for (const raw of jobIds) {
        const jobId = String(raw ?? '')
        if (!jobId) continue
        if (evaluatingJobIds.delete(jobId)) {
          counts.evaluating -= 1
          pendingJobIds.add(jobId)
          counts.pending += 1
          changed = true
        }
      }
      if (changed) emit()
    },
    /** 详情判定开始：待评估 -> 正在评估 */
    startDetail(jobId) {
      const id = String(jobId ?? '')
      if (!id || completedJobIds.has(id) || evaluatingJobIds.has(id)) return
      ensureSeen(id)
      if (pendingJobIds.delete(id)) counts.pending -= 1
      evaluatingJobIds.add(id)
      counts.evaluating += 1
      emit()
    },
    /** 详情判定完成：最终判定，计入已完成 */
    finishDetail(jobId, { cached = false } = {}) {
      const id = String(jobId ?? '')
      if (!id || completedJobIds.has(id)) return
      ensureSeen(id)
      if (evaluatingJobIds.delete(id)) counts.evaluating -= 1
      pendingJobIds.delete(id)
      completedJobIds.add(id)
      counts.completed += 1
      if (!cached || freshJobIds.has(id)) counts.fresh += 1
      else counts.cached += 1
      freshJobIds.delete(id)
      emit()
    },
    abortDetail(jobId) {
      const id = String(jobId ?? '')
      if (!id || !evaluatingJobIds.delete(id)) return
      counts.evaluating -= 1
      pendingJobIds.add(id)
      counts.pending += 1
      emit()
    },
    /** 运行结束时强制发送最后一次快照 */
    finish() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      return send(true).finally(() => {
        disposed = true
      })
    }
  }
}
