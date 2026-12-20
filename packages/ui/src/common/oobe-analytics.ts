/** OOBE 关闭/取消埋点相关的主进程-渲染层共享契约。 */

export type OobeCloseSource = 'window_close' | 'cancel_button'

export interface OobeScreenSnapshot {
  /** 当前屏幕；加载中为 'boot'，加载失败为 'boot_error' */
  screen_key: string
  step_key?: string
  step_index?: number
  sub_view?: string
}

export const OOBE_BOOT_SCREEN: OobeScreenSnapshot = Object.freeze({ screen_key: 'boot' })
export const OOBE_BOOT_ERROR_SCREEN: OobeScreenSnapshot = Object.freeze({
  screen_key: 'boot_error'
})

/** 把渲染层同步过来的快照收敛成只含白名单字段的普通对象。 */
export function normalizeOobeScreenSnapshot(input: unknown): OobeScreenSnapshot {
  const record =
    input && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}
  const screenKey =
    typeof record.screen_key === 'string' && record.screen_key.trim()
      ? record.screen_key.trim()
      : OOBE_BOOT_SCREEN.screen_key
  const snapshot: OobeScreenSnapshot = { screen_key: screenKey }
  if (typeof record.step_key === 'string' && record.step_key.trim()) {
    snapshot.step_key = record.step_key.trim()
  }
  if (typeof record.step_index === 'number' && Number.isFinite(record.step_index)) {
    snapshot.step_index = Math.trunc(record.step_index)
  }
  if (typeof record.sub_view === 'string' && record.sub_view.trim()) {
    snapshot.sub_view = record.sub_view.trim()
  }
  return snapshot
}
