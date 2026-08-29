export interface ExitReason {
  /** 字符串主键，如 'LOGIN_STATUS_INVALID' */
  readonly code: string
  /**
   * 迁移期内对应的旧数字退出码。
   * **守护进程合成的原因没有这一项**——它们不是任务产生的退出码。
   */
  readonly legacyExitCode?: number
  /** 该原因下是否应当重启 */
  readonly restartable: boolean
  /** 面向用户的说明 */
  readonly message: string
}

export declare const EXIT_REASON: Readonly<Record<string, ExitReason>>

/** 这个数字退出码是不是已登记的、程序有意产生的退出？未登记一律 false。 */
export declare function isKnownLegacyExitCode(legacyExitCode: unknown): boolean

/** 这个原因该不该重启？**未登记的 code 一律返回 true**。 */
export declare function isRestartable(code: unknown): boolean

export declare function toLegacyExitCode(code: unknown): number | undefined

export declare function fromLegacyExitCode(legacyExitCode: unknown): string | undefined

/** 「不自动重启」的旧数字退出码集合（不含表示正常退出的 0）。 */
export declare function getNoAutoRestartLegacyExitCodes(): number[]

/** 与迁移前手写枚举同构的双向映射：名 -> 码，且 码 -> 名。 */
export declare function buildLegacyExitCodeEnum(): Record<string, string | number>
