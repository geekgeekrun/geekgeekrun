export interface ExitReason {
  /** 字符串主键，如 'LOGIN_STATUS_INVALID' */
  readonly code: string
  /** 该原因下是否应当重启 */
  readonly restartable: boolean
  /** 面向用户的说明 */
  readonly message: string
}

export declare const EXIT_REASON: Readonly<Record<string, ExitReason>>

/** 这个原因该不该重启？**未登记的 code 一律返回 true**。 */
export declare function isRestartable(code: unknown): boolean

export interface ResolvedExitReason {
  code: string
  message: string
  detail?: Record<string, unknown>
  source: 'synthesized' | 'reported' | 'legacy-exit-code'
  restartable: boolean
}

/** 判定一次退出算什么原因。用户主动停止 > 任务上报 > 旧数字码 > 未上报崩溃。 */
export declare function resolveExitReason(params: {
  taskId?: string
  exitCode: number | null
  wasStoppedByUser: boolean
  report: { code?: string; message?: string; detail?: Record<string, unknown> } | null
}): ResolvedExitReason
