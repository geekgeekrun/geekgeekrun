export declare const IPC_EXIT_REPORT_TYPE: string
export declare const IPC_EXIT_REPORT_ENV: string

export declare function reportExitReason(params: {
  code: string
  message?: string
  detail?: Record<string, unknown>
  timeoutMs?: number
}): Promise<boolean>

export declare function exitWithReason(
  code: string,
  options?: {
    ok?: boolean
    message?: string
    detail?: Record<string, unknown>
    exit?: (code: number) => void
  }
): Promise<void>
