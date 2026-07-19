import { app } from 'electron'

/**
 * 重新拉起本应用（守护进程 / 自动开聊 worker / 登录页子进程 / 依赖下载子进程等）时，
 * 传给 electron 的「应用入口」参数前缀。
 *
 * 开发模式下 electron 以 `electron .` 启动，`process.argv[1]` 是相对路径 `'.'`。若把它
 * 透传给一个 cwd 不同的子进程去 spawn（例如复用了别处启动、cwd 位于打包产物目录的
 * 守护进程），`'.'` 会相对错误的 cwd 解析，报
 * 「Unable to find Electron app at ...\dist\win-unpacked」。
 * 改用 `app.getAppPath()`（**绝对**应用根目录），与子进程 cwd 无关，稳定可靠。
 *
 * 打包模式下入口即可执行文件自身，无需再传入口路径（保持原行为，返回空数组）。
 */
export function getReLaunchEntryArgs(): string[] {
  return process.env.NODE_ENV === 'development' ? [app.getAppPath()] : []
}
