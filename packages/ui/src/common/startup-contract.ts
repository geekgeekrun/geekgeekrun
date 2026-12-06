/**
 * 桌面启动状态页与主进程之间的契约。
 *
 * 放在 common 是因为三处都要用：主进程注册 handler、preload 暴露 API、渲染层
 * 渲染失败原因。失败用**结果对象**而不是 Promise reject——Electron IPC 对自定义
 * Error 字段的序列化不可靠，而界面需要拿到 `reason` 与可展示的 `message`。
 */

export type DaemonLaunchFailureReason =
  /** 等待就绪超过上限 */
  | 'timeout'
  /** 派生的守护进程启动后立即退出 */
  | 'spawn-exit'
  /** 派生本身失败 / 会话建立失败 */
  | 'spawn-error'
  /** 锁文件指向的实例仍存活，但不响应 /healthz */
  | 'unresponsive'
  /** daemon 侧单例仲裁放弃（如空锁长时间未写入） */
  | 'unavailable'

export interface DaemonLaunchFailure {
  ok: false
  reason: DaemonLaunchFailureReason
  message: string
  /** 可展开的原始错误（如 stderr 尾部） */
  detail?: string
  /** 仅 unresponsive 有意义：进程身份是否可核验（可核验才允许强制重启） */
  canForce?: boolean
}

export interface DaemonLaunchSuccess {
  ok: true
}

export type DaemonLaunchResult = DaemonLaunchSuccess | DaemonLaunchFailure

/** 启动状态 IPC 通道 */
export const STARTUP_IPC = {
  wait: 'startup:wait-daemon',
  retry: 'startup:retry-daemon',
  forceRestart: 'startup:force-restart-daemon',
  quit: 'startup:quit'
} as const
