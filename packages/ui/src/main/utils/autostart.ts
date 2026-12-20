import { app } from 'electron'

/**
 * 开机自启。
 *
 * 守护进程本身不需要改动——它是被界面进程拉起的，界面自启了它自然就起来。
 * 这也是定时任务能在「用户没手动开界面」时触发的前提（见 schedules-engine）。
 *
 * **开发态不可用**：`app.setLoginItemSettings` 注册的是当前可执行文件的路径。
 * 未打包时那是 Electron 自己的二进制（`.../node_modules/electron/dist/Electron.app`），
 * 注册进去只会在开机时拉起一个空的 Electron，既没用又难清理。
 * 因此这里显式返回不可用，并给出原因，而不是让它"设置成功了但行为莫名其妙"。
 */

export interface AutostartStatus {
  /** 当前是否已设置开机自启 */
  enabled: boolean
  /** 本环境是否支持设置 */
  available: boolean
  /** 不支持时的原因；支持时为 null */
  unavailableReason: string | null
}

const DEV_REASON =
  '开发模式下不可用：注册的会是 Electron 自身的可执行文件路径，开机只会拉起一个空壳。请在打包后的应用里设置。'

export function getAutostart(): AutostartStatus {
  if (!app.isPackaged) {
    return { enabled: false, available: false, unavailableReason: DEV_REASON }
  }
  try {
    const { openAtLogin } = app.getLoginItemSettings()
    return { enabled: Boolean(openAtLogin), available: true, unavailableReason: null }
  } catch (err) {
    return {
      enabled: false,
      available: false,
      unavailableReason: `系统拒绝了查询：${(err as Error).message}`
    }
  }
}

/**
 * 设置开机自启。返回设置之后的**实际**状态——不是回显入参。
 *
 * 系统层面可能拒绝（受管设备的策略、权限不足），此时应当如实反映失败，
 * 而不是让界面显示"已开启"而实际没有。
 */
export function setAutostart(enabled: boolean): AutostartStatus {
  if (!app.isPackaged) {
    return { enabled: false, available: false, unavailableReason: DEV_REASON }
  }
  try {
    app.setLoginItemSettings({ openAtLogin: enabled })
  } catch (err) {
    return {
      enabled: getAutostart().enabled,
      available: false,
      unavailableReason: `系统拒绝了设置：${(err as Error).message}`
    }
  }
  // 回读一次：以系统的实际状态为准
  return getAutostart()
}
