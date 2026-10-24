export interface BrowserLaunchRetryOptions {
  baseMs: number
  factor: number
  maxDelayMs: number
  maxAttempts: number
}

export declare const BROWSER_LAUNCH_RETRY_DEFAULTS: Readonly<BrowserLaunchRetryOptions>
export declare const BROWSER_LAUNCH_RETRY_BASE_ENV: string

export declare class BrowserLaunchFailedError extends Error {
  readonly code: 'BROWSER_LAUNCH_FAILED'
  readonly detail: { attempts: number; maxAttempts: number; lastError: string }
}

export declare class BrowserLaunchAbortedError extends Error {
  readonly code: 'USER_REFUSED_CONTINUE'
  readonly detail: {
    attempts: number
    maxAttempts: number
    elapsedMs: number
    lastError: string
  }
}

export interface BrowserLaunchBackoff {
  readonly attempts: number
  readonly maxAttempts: number
  readonly exhausted: boolean
  readonly nextDelayMs: number
  readonly startedAt: number
  readonly elapsedMs: number
  recordFailure(): void
  reset(): void
}

export interface BrowserLaunchRetryExhaustedInfo {
  attempts: number
  maxAttempts: number
  elapsedMs: number
  nextDelayMs: number
  error: unknown
}

/** 标记首次初始化完成：此后不再退避、不再征询 */
export declare function markBrowserLaunchInitialized(): void
export declare function isBrowserLaunchInitialized(): boolean
/** 仅测试用 */
export declare function resetBrowserLaunchInitialization(): void

export declare function resolveBrowserLaunchRetryOptions(
  env?: Record<string, string | undefined>
): BrowserLaunchRetryOptions

export declare function createBrowserLaunchBackoff(
  options?: Partial<BrowserLaunchRetryOptions>
): BrowserLaunchBackoff

export declare function launchWithBackoff<T>(params: {
  launch: () => Promise<T>
  backoff: BrowserLaunchBackoff
  onRetry?: (info: {
    attempt: number
    maxAttempts: number
    delayMs: number
    error: unknown
  }) => void
  onExhausted?: (info: BrowserLaunchRetryExhaustedInfo) => Promise<'continue' | 'abort'>
  sleep?: (ms: number) => Promise<unknown>
}): Promise<T>
