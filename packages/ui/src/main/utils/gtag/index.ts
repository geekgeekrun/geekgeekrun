import buildInfo from '../../../common/build-info.json'
import os from 'node:os'
import {
  createAnalyticsClient,
  installNodeErrorHandlers,
  type AnalyticsClient
} from '@geekgeekrun/utils/analytics/client.mjs'
import { setDefaultAnalyticsClient } from '@geekgeekrun/utils/analytics/default-client.mjs'

type LowercaseLetter =
  | 'a'
  | 'b'
  | 'c'
  | 'd'
  | 'e'
  | 'f'
  | 'g'
  | 'h'
  | 'i'
  | 'j'
  | 'k'
  | 'l'
  | 'm'
  | 'n'
  | 'o'
  | 'p'
  | 'q'
  | 'r'
  | 's'
  | 't'
  | 'u'
  | 'v'
  | 'w'
  | 'x'
  | 'y'
  | 'z'
type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
type Underscore = '_'

type ValidChar = LowercaseLetter | Digit | Underscore

type StartsWithLowercase<S extends string> = S extends `${LowercaseLetter}${string}` ? S : never
type EndsWithLowercaseOrDigit<S extends string> = S extends `${string}${LowercaseLetter | Digit}`
  ? S
  : never
type ContainsOnlyValidChars<S extends string> = S extends `${ValidChar}${infer Rest}`
  ? ContainsOnlyValidChars<Rest>
  : S extends ''
    ? S
    : never

type ValidString<S extends string> =
  StartsWithLowercase<S> extends never
    ? never
    : EndsWithLowercaseOrDigit<S> extends never
      ? never
      : ContainsOnlyValidChars<S> extends never
        ? never
        : S

export type UiAnalyticsRole = 'ui' | 'worker'

interface UiAnalyticsInitOptions {
  processRole?: UiAnalyticsRole
  uiMode?: string
  workerMode?: string
  parentRole?: string
}

// 构建期由 electron.vite.config.ts 替换为真实值；未配置时为占位符/空串（no-op）。
const BUILD_GTAG_MEASUREMENT_ID = '__GGR_GTAG_MEASUREMENT_ID__'
const BUILD_GTAG_API_SECRET = '__GGR_GTAG_API_SECRET__'

function isUsableCredential(value: string): boolean {
  const text = String(value ?? '').trim()
  return Boolean(text) && !text.startsWith('__GGR_') && !text.startsWith('<')
}

function applyBuildCredentialsToEnv(): void {
  if (isUsableCredential(BUILD_GTAG_MEASUREMENT_ID)) {
    if (!process.env.GEEKGEEKRUN_GTAG_MEASUREMENT_ID) {
      process.env.GEEKGEEKRUN_GTAG_MEASUREMENT_ID = BUILD_GTAG_MEASUREMENT_ID.trim()
    }
  }
  if (isUsableCredential(BUILD_GTAG_API_SECRET)) {
    if (!process.env.GEEKGEEKRUN_GTAG_API_SECRET) {
      process.env.GEEKGEEKRUN_GTAG_API_SECRET = BUILD_GTAG_API_SECRET.trim()
    }
  }
}

let analyticsClient: AnalyticsClient | null = null
let errorHandlersInstalled = false
let exitHookInstalled = false

function resolveRoleFromArgv(): UiAnalyticsInitOptions {
  const modeArg = process.argv.find((arg) => arg.startsWith('--mode='))
  const mode = modeArg ? modeArg.slice('--mode='.length) : ''
  if (!mode) return { processRole: 'ui', uiMode: 'default' }
  return { processRole: 'ui', uiMode: mode }
}

/**
 * 初始化 UI 主进程（含独立助手与 worker）的共享遥测客户端。
 * 应在进程入口尽早调用；重复调用返回同一实例。
 */
export function initUiAnalytics(options: UiAnalyticsInitOptions = {}): AnalyticsClient {
  if (analyticsClient) return analyticsClient
  applyBuildCredentialsToEnv()
  const resolved = { ...resolveRoleFromArgv(), ...options }
  analyticsClient = createAnalyticsClient({
    appVersion: buildInfo.version,
    processRole: resolved.processRole ?? 'ui',
    uiMode: resolved.processRole === 'worker' ? undefined : resolved.uiMode ?? 'default',
    workerMode: resolved.processRole === 'worker' ? resolved.workerMode : undefined,
    parentRole: resolved.parentRole,
    strict: process.env.GEEKGEEKRUN_ANALYTICS_STRICT === '1'
  })
  setDefaultAnalyticsClient(analyticsClient)
  if (!errorHandlersInstalled && analyticsClient.enabled) {
    errorHandlersInstalled = true
    installNodeErrorHandlers(analyticsClient, {
      source: resolved.processRole === 'worker' ? 'worker' : 'main'
    })
  }
  if (!exitHookInstalled) {
    exitHookInstalled = true
    process.once('exit', () => {
      try {
        analyticsClient?.recordProcessExit('normal')
      } catch {
        // 进程退出阶段不能再抛错
      }
    })
  }
  return analyticsClient
}

export function getUiAnalyticsClient(): AnalyticsClient {
  return analyticsClient ?? initUiAnalytics()
}

export async function flushUiAnalytics(timeoutMs = 1000): Promise<boolean> {
  if (!analyticsClient) return true
  return analyticsClient.flush({ timeoutMs })
}

export async function shutdownUiAnalytics(
  exitReason = 'normal',
  timeoutMs = 1000
): Promise<boolean> {
  if (!analyticsClient) return true
  return analyticsClient.shutdown({ exitReason, timeoutMs })
}

export default async function gtag<T extends string>(
  name: ValidString<T>,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  params: Record<string, any> = {}
) {
  const normalizedParams = { ...params }
  Object.keys(normalizedParams).forEach((k) => {
    if ([null, undefined].includes(normalizedParams[k])) {
      delete normalizedParams[k]
    }
  })
  // 保持既有事件字段兼容（app_version / os_info 由共享客户端统一附加）
  const eventParams = {
    ...normalizedParams,
    app_version: buildInfo.version,
    app_build_hash: buildInfo.buildHash,
    os_info: `${os.type()} | ${os.release()} | ${os.arch()}`,
    t: Number(new Date())
  }
  try {
    getUiAnalyticsClient().track(String(name).replace(/-/g, '_'), eventParams)
  } catch (err) {
    console.error('gtag error', err)
  }
}

// Fire a page view event.
export function gtagPageView(
  page_title = document?.title ?? '',
  page_location = location.href,
  additionalParams = {}
) {
  return gtag('page_view', {
    page_location,
    page_title,
    ...additionalParams
  })
}

// Fire an error event.
export function gtagApplicationError(error: string, additionalParams = {}) {
  // Note: 'error' is a reserved event name and cannot be used
  // see https://developers.google.com/analytics/devguides/collection/protocol/ga4/reference?client_type=gtag#reserved_names
  return gtag('application_error', {
    error,
    ...additionalParams
  })
}
