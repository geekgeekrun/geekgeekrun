/**
 * 依赖下载子进程与父窗口之间的协议工具。
 *
 * 抽出来是为了让「消息形状 / 失败原因 / 成功判据 / 看门狗」可以脱离 Electron
 * 直接单测；子进程与窗口工厂都只消费这里的纯函数。
 */
import { EXIT_REASON } from '@geekgeekrun/protocol/exit-reasons.mjs'

export const DOWNLOAD_FAILED_REASON = EXIT_REASON.DEPENDENCY_DOWNLOAD_FAILED.code

export interface DownloadErrorMessage {
  type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR'
  reason: string
  name?: string
  message: string
  stack?: string
}

export interface DownloadErrorPayload {
  reason?: unknown
  message?: unknown
  [key: string]: unknown
}

/** 子进程失败时回传给父窗口的消息。 */
export function buildDownloadErrorMessage(err: unknown): DownloadErrorMessage {
  if (err instanceof Error) {
    return {
      type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
      reason: DOWNLOAD_FAILED_REASON,
      name: err.name,
      message: err.message,
      stack: err.stack
    }
  }
  return {
    type: 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
    reason: DOWNLOAD_FAILED_REASON,
    message: String(err)
  }
}

/**
 * 父窗口在子进程退出时的失败结论。
 *
 * 优先用子进程经 IPC 回传的 reason；没收到消息（崩溃/被 kill）时回退为
 * `DEPENDENCY_DOWNLOAD_FAILED`，不误判成功。
 */
export function resolveDownloadFailure(lastError: DownloadErrorPayload | null): {
  code: string
  message: string
  detail: DownloadErrorPayload | null
} {
  return {
    code:
      typeof lastError?.reason === 'string' ? lastError.reason : DOWNLOAD_FAILED_REASON,
    message:
      typeof lastError?.message === 'string'
        ? lastError.message
        : 'PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR',
    detail: lastError
  }
}

/** 成功判据：退出码 0 且期望版本的浏览器文件确实存在。 */
export function isDownloadSuccess(
  exitCode: number | null,
  executablePath: string,
  exists: (filePath: string) => boolean = () => false
): boolean {
  return exitCode === 0 && exists(executablePath)
}

export interface ProgressWatchdog {
  onProgress: (downloadedBytes: number, totalBytes: number) => void
  dispose: () => void
}

/**
 * 进度停滞看门狗：未完成时每来一次进度就重置计时，停滞超过 timeoutMs 触发 onTimeout。
 * 进度到达 total 后不再计时。
 */
export function createProgressWatchdog(options: {
  onTimeout: () => void
  timeoutMs?: number
}): ProgressWatchdog {
  const timeoutMs = options.timeoutMs ?? 10_000
  let timer: ReturnType<typeof setTimeout> | null = null

  function clear(): void {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  return {
    onProgress(downloadedBytes, totalBytes) {
      clear()
      if (downloadedBytes === totalBytes) return
      timer = setTimeout(() => {
        timer = null
        options.onTimeout()
      }, timeoutMs)
    },
    dispose: clear
  }
}
