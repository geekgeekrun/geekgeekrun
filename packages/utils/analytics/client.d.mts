export interface AnalyticsTransportResult {
  ok: boolean
  status?: number
  retryable?: boolean
}

export interface AnalyticsTransport {
  send(payload: {
    clientId: string
    userProperties: Record<string, string | number | boolean | undefined>
    events: Array<{ name: string; params: Record<string, unknown>; timestamp_micros: number }>
  }): Promise<AnalyticsTransportResult>
}

export interface AnalyticsClientOptions {
  runtimeDir?: string
  env?: Record<string, string | undefined>
  now?: () => number
  appVersion?: string
  processRole?: 'ui' | 'daemon' | 'worker' | 'mcp' | string
  uiMode?: string
  workerMode?: string
  parentRole?: string
  clientId?: string
  transport?: AnalyticsTransport
  credentials?: { measurementId: string; apiSecret: string } | null
  outputFile?: string
  localOnly?: boolean
  disable?: boolean
  strict?: boolean
  batchSize?: number
  flushIntervalMs?: number
  maxQueueSize?: number
  orphanAgeMs?: number
  retryBaseMs?: number
  retryMaxMs?: number
  sessionTtlMs?: number
  platform?: string
  osInfo?: string
  pid?: number
  logger?: Pick<Console, 'warn' | 'log'>
}

export interface AnalyticsClient {
  readonly enabled: boolean
  readonly processRole: string
  readonly clientId: string
  readonly sessionId: string
  readonly queueLength: number
  readonly droppedCount: number
  readonly outputFile: string
  readonly networkEnabled: boolean
  readonly queueFilePath: string
  track(name: string, params?: Record<string, unknown>): boolean
  flush(options?: { timeoutMs?: number }): Promise<boolean>
  shutdown(options?: { exitReason?: string; timeoutMs?: number }): Promise<boolean>
  recordProcessExit(exitReason?: string): void
  start(): void
  reportError(options: {
    errorSource: string
    error?: unknown
    errorCode?: string
    fatal?: boolean
    workerMode?: string
    uiMode?: string
  }): void
  claimOrphanQueues(): Promise<void>
  drain(): Promise<void>
}

export function createAnalyticsClient(options?: AnalyticsClientOptions): AnalyticsClient
export function getOrCreateClientId(options?: { runtimeDir?: string }): string
export function classifyError(err: unknown): string
export function installNodeErrorHandlers(
  client: AnalyticsClient,
  options?: {
    role?: string
    source?: string
    fatal?: boolean
    onError?: (kind: string, error: unknown) => void
  }
): () => void
export const ANALYTICS_OUTPUT_FILE_ENV: string
export const ANALYTICS_LOCAL_ONLY_ENV: string
export const GA_ENDPOINT: string
export const GA_DEBUG_ENDPOINT: string
export const ANALYTICS_SCHEMA_VERSION: string
export function resolveCredentials(options?: {
  env?: Record<string, string | undefined>
  generatedPath?: string
}): { measurementId: string; apiSecret: string } | null
export function getOrCreateSession(options?: {
  runtimeDir?: string
  now?: () => number
  ttlMs?: number
}): { session_id: string; created: boolean }
export function getFirstLaunchInfo(options?: {
  runtimeDir?: string
  appVersion?: string
}): { is_first_launch: boolean; first_seen_version: string }
export const ANALYTICS_SESSION_TTL_MS: number
export function createGaTransport(options?: Record<string, unknown>): AnalyticsTransport
export function validateEvent(
  name: string,
  params?: Record<string, unknown>,
  options?: { strict?: boolean }
): { valid: boolean; reason?: string; params: Record<string, unknown> }
export const EVENT_SCHEMAS: Record<string, { required: string[]; allowed: Set<string> }>
export const REGISTERED_EVENT_NAMES: readonly string[]
export function isRegisteredEvent(name: string): boolean
