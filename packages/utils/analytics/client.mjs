import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { getRuntimeFolderPath } from '../runtime-dir.mjs'
import { resolveCredentials } from './credentials.mjs'
import {
  ANALYTICS_SESSION_TTL_MS,
  getFirstLaunchInfo,
  getOrCreateSession
} from './session.mjs'
import { ANALYTICS_SCHEMA_VERSION, validateEvent } from './events.mjs'
import { GA_DEBUG_ENDPOINT, GA_ENDPOINT, createGaTransport } from './transport.mjs'
import { classifyError } from './error-classify.mjs'

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))

function readOsMachineId() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'reg',
        ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
        { encoding: 'utf-8', timeout: 1500, windowsHide: true }
      )
      const matched = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i)
      return matched ? matched[1].trim() : ''
    }
    if (process.platform === 'darwin') {
      const out = execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], {
        encoding: 'utf-8',
        timeout: 1500
      })
      const matched = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/)
      return matched ? matched[1].trim() : ''
    }
    for (const filePath of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
      try {
        const value = fs.readFileSync(filePath, 'utf-8').trim()
        if (value) return value
      } catch {
        // 尝试下一个来源
      }
    }
  } catch {
    // 读取系统机器码失败时走持久化匿名 ID 回落
  }
  return ''
}

const clientIdCache = new Map()

export function getOrCreateClientId({ runtimeDir = getRuntimeFolderPath() } = {}) {
  if (clientIdCache.has(runtimeDir)) return clientIdCache.get(runtimeDir)
  const osMachineId = readOsMachineId()
  if (osMachineId) {
    const id = createHash('sha256').update(osMachineId).digest('hex').slice(0, 32)
    clientIdCache.set(runtimeDir, id)
    return id
  }
  const filePath = path.join(runtimeDir, 'analytics', 'client-id')
  try {
    const existing = fs.readFileSync(filePath, 'utf-8').trim()
    if (existing) {
      clientIdCache.set(runtimeDir, existing)
      return existing
    }
  } catch {
    // 文件不存在则创建
  }
  const id = randomUUID()
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, id)
  } catch {
    // 写入失败仍在本次进程内使用该 ID
  }
  clientIdCache.set(runtimeDir, id)
  return id
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err?.code === 'EPERM'
  }
}

function atomicWriteFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  fs.writeFileSync(tmp, content)
  fs.renameSync(tmp, filePath)
}

function parseQueueFileName(name) {
  const matched = name.match(/^(.+)-(\d+)-(\d+)\.jsonl$/)
  if (!matched) return null
  return { role: matched[1], pid: Number(matched[2]), startTs: Number(matched[3]) }
}

export const ANALYTICS_OUTPUT_FILE_ENV = 'GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE'
export const ANALYTICS_LOCAL_ONLY_ENV = 'GEEKGEEKRUN_ANALYTICS_LOCAL_ONLY'

export function createAnalyticsClient({
  runtimeDir = getRuntimeFolderPath(),
  env = process.env,
  now = () => Date.now(),
  appVersion = '0.0.0',
  processRole = 'ui',
  uiMode,
  workerMode,
  parentRole,
  clientId: providedClientId,
  transport: providedTransport,
  credentials,
  outputFile: providedOutputFile,
  localOnly = env[ANALYTICS_LOCAL_ONLY_ENV] === '1',
  disable = env.GEEKGEEKRUN_GTAG_DISABLE === '1',
  strict = false,
  batchSize = 25,
  flushIntervalMs = 2000,
  maxQueueSize = 2000,
  orphanAgeMs = 60_000,
  retryBaseMs = 2000,
  retryMaxMs = 60_000,
  sessionTtlMs = ANALYTICS_SESSION_TTL_MS,
  platform = process.platform,
  osInfo = `${os.type()} | ${os.release()} | ${os.arch()}`,
  pid = process.pid,
  logger = console
} = {}) {
  let enabled = !disable
  let transport = providedTransport
  let debug = env.GEEKGEEKRUN_GTAG_DEBUG === '1'
  const rawOutputFile = providedOutputFile ?? env[ANALYTICS_OUTPUT_FILE_ENV]
  const outputFile =
    typeof rawOutputFile === 'string' && rawOutputFile.trim()
      ? path.resolve(rawOutputFile.trim())
      : ''
  const recordingEnabled = Boolean(outputFile)

  if (enabled && !transport) {
    if (localOnly || env.NODE_ENV === 'test') {
      // 测试/本地记录模式默认不出网；只有显式传入 transport 才走网络路径
      transport = null
    } else {
      const resolved = credentials !== undefined ? credentials : resolveCredentials({ env })
      if (resolved) {
        transport = createGaTransport({
          measurementId: resolved.measurementId,
          apiSecret: resolved.apiSecret,
          endpoint: debug ? GA_DEBUG_ENDPOINT : GA_ENDPOINT,
          debug
        })
      }
    }
  }
  const networkEnabled = Boolean(transport)
  if (!networkEnabled && !recordingEnabled) {
    enabled = false
  }

  const startTs = now()
  let sessionId = ''
  let firstSeenVersion = appVersion
  let isFirstLaunch = false
  let sessionCreated = false
  let resolvedClientId = providedClientId || ''
  let queueFile = ''
  const memoryQueue = []
  let droppedCount = 0
  let stopped = false
  let exitedTracked = false
  let intervalTimer = null
  let retryTimer = null
  let retryDelayMs = retryBaseMs
  let draining = null
  let orphanPromise = null
  let warningLogged = false

  function logWarnOnce(message) {
    if (warningLogged) return
    warningLogged = true
    try {
      logger?.warn?.(message)
    } catch {
      // 日志失败不影响业务流程
    }
  }

  if (enabled) {
    const runtime = runtimeDir || getRuntimeFolderPath()
    const session = getOrCreateSession({ runtimeDir: runtime, now, ttlMs: sessionTtlMs })
    sessionId = session.session_id
    sessionCreated = session.created
    const launchInfo = getFirstLaunchInfo({ runtimeDir: runtime, appVersion })
    isFirstLaunch = launchInfo.is_first_launch
    firstSeenVersion = launchInfo.first_seen_version
    resolvedClientId =
      resolvedClientId || env.GEEKGEEKRUN_ANALYTICS_CLIENT_ID || getOrCreateClientId({ runtimeDir: runtime })
    const queueDir = path.join(runtime, 'analytics', 'queue')
    queueFile = path.join(queueDir, `${processRole}-${pid}-${startTs}.jsonl`)
  }

  function commonParams() {
    const params = {
      process_role: processRole,
      app_version: appVersion,
      platform,
      os_info: osInfo,
      session_id: sessionId,
      first_seen_version: firstSeenVersion,
      schema_version: ANALYTICS_SCHEMA_VERSION
    }
    if (uiMode) params.ui_mode = uiMode
    if (workerMode) params.worker_mode = workerMode
    return params
  }

  function userProperties() {
    const props = {
      app_version: appVersion,
      os_platform: platform,
      first_seen_version: firstSeenVersion
    }
    if (uiMode) props.ui_mode = uiMode
    if (workerMode) props.worker_mode = workerMode
    return props
  }

  function appendOutputFile(event) {
    if (!outputFile) return
    try {
      fs.mkdirSync(path.dirname(outputFile), { recursive: true })
      fs.appendFileSync(outputFile, `${JSON.stringify(event)}\n`)
    } catch (err) {
      logWarnOnce(`[analytics] 写入埋点输出文件失败：${err?.message ?? err}`)
    }
  }

  function ensureQueueFile() {
    if (!queueFile) return
    try {
      fs.mkdirSync(path.dirname(queueFile), { recursive: true })
      if (!fs.existsSync(queueFile)) fs.writeFileSync(queueFile, '')
    } catch (err) {
      logWarnOnce(`[analytics] 无法创建队列文件：${err?.message ?? err}`)
    }
  }

  function appendQueueFile(event) {
    if (!queueFile || stopped) return
    try {
      fs.mkdirSync(path.dirname(queueFile), { recursive: true })
      fs.appendFileSync(queueFile, `${JSON.stringify(event)}\n`)
    } catch (err) {
      logWarnOnce(`[analytics] 写入队列文件失败：${err?.message ?? err}`)
    }
  }

  function rewriteQueueFile() {
    if (!queueFile) return
    try {
      const content = memoryQueue.map((event) => JSON.stringify(event)).join('\n')
      atomicWriteFile(queueFile, content ? `${content}\n` : '')
    } catch (err) {
      logWarnOnce(`[analytics] 重写队列文件失败：${err?.message ?? err}`)
    }
  }

  function removeEvents(events) {
    const ids = new Set(events.map((event) => event.id))
    for (let index = memoryQueue.length - 1; index >= 0; index -= 1) {
      if (ids.has(memoryQueue[index].id)) memoryQueue.splice(index, 1)
    }
    rewriteQueueFile()
  }

  function track(name, params = {}) {
    if (!enabled) return false
    let validation
    try {
      validation = validateEvent(name, params, { strict })
    } catch (err) {
      throw err
    }
    if (!validation.valid) {
      try {
        logger?.warn?.(`[analytics] 事件被忽略：${validation.reason}`)
      } catch {
        // ignore
      }
      return false
    }
    const event = {
      id: randomUUID(),
      name,
      params: { ...validation.params, ...commonParams() },
      timestamp_micros: Math.floor(now() * 1000)
    }
    appendOutputFile(event)
    if (!networkEnabled) return true
    memoryQueue.push(event)
    appendQueueFile(event)
    if (memoryQueue.length > maxQueueSize) {
      const overflow = memoryQueue.length - maxQueueSize
      memoryQueue.splice(0, overflow)
      droppedCount += overflow
      rewriteQueueFile()
      logWarnOnce(`[analytics] 队列超过上限，丢弃最旧事件 ${droppedCount} 条`)
    }
    if (memoryQueue.length >= batchSize) {
      void drain()
    }
    return true
  }

  async function sendBatch(events, propsOverride) {
    const props = propsOverride ?? userProperties()
    let result
    try {
      result = await transport.send({
        clientId: resolvedClientId,
        userProperties: props,
        events
      })
    } catch (err) {
      result = { ok: false, retryable: true, status: 0, error: err }
    }
    if (result?.ok) {
      removeEvents(events)
      retryDelayMs = retryBaseMs
      return { ok: true }
    }
    if (result?.retryable) {
      logWarnOnce(`[analytics] 发送失败（status=${result?.status ?? 0}），稍后重试`)
      return { ok: false, retryable: true }
    }
    removeEvents(events)
    logWarnOnce(`[analytics] 丢弃被拒绝的事件批次（status=${result?.status ?? 0}）`)
    return { ok: false, retryable: false }
  }

  function scheduleRetry() {
    if (retryTimer || stopped) return
    const delay = Math.min(retryMaxMs, Math.max(0, retryDelayMs))
    retryDelayMs = Math.min(retryMaxMs, retryDelayMs * 2)
    retryTimer = setTimeout(() => {
      retryTimer = null
      void drain()
    }, delay)
    retryTimer.unref?.()
  }

  async function drain() {
    if (!enabled || !networkEnabled || stopped) return
    if (draining) return draining
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    draining = (async () => {
      while (memoryQueue.length > 0 && enabled && !stopped) {
        const batch = memoryQueue.slice(0, batchSize)
        const result = await sendBatch(batch)
        if (result.retryable) {
          scheduleRetry()
          break
        }
      }
    })().finally(() => {
      draining = null
    })
    return draining
  }

  async function flush({ timeoutMs = 1000 } = {}) {
    if (!enabled) return true
    if (!networkEnabled) return true
    if (timeoutMs <= 0) return memoryQueue.length === 0
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs)
      timer.unref?.()
    })
    try {
      const result = await Promise.race([
        drain().then(() => memoryQueue.length === 0),
        timeout
      ])
      return Boolean(result)
    } finally {
      clearTimeout(timer)
    }
  }

  async function claimOrphanQueues() {
    if (!enabled || !networkEnabled) return
    if (orphanPromise) return orphanPromise
    orphanPromise = (async () => {
      const queueDir = path.join(runtimeDir || getRuntimeFolderPath(), 'analytics', 'queue')
      let entries
      try {
        entries = fs.readdirSync(queueDir)
      } catch {
        return
      }
      for (const entry of entries) {
        if (!entry.endsWith('.jsonl')) continue
        const fullPath = path.join(queueDir, entry)
        if (fullPath === queueFile) continue
        const parsed = parseQueueFileName(entry)
        if (!parsed) continue
        if (parsed.pid === pid || isPidAlive(parsed.pid)) continue
        try {
          const stat = fs.statSync(fullPath)
          if (now() - stat.mtimeMs < orphanAgeMs) continue
          const sendingPath = `${fullPath}.sending-${process.pid}-${randomUUID()}`
          fs.renameSync(fullPath, sendingPath)
          const lines = fs
            .readFileSync(sendingPath, 'utf-8')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
          const events = []
          for (const line of lines) {
            try {
              const event = JSON.parse(line)
              if (event && typeof event.name === 'string') events.push(event)
            } catch {
              // 跳过损坏行
            }
          }
          let failed = false
          for (let index = 0; index < events.length; index += batchSize) {
            const batch = events.slice(index, index + batchSize)
            const first = batch[0]
            if (!first) continue
            const props = {
              app_version: first.params?.app_version ?? appVersion,
              os_platform: first.params?.platform ?? platform,
              first_seen_version: first.params?.first_seen_version ?? firstSeenVersion,
              ...(first.params?.ui_mode ? { ui_mode: first.params.ui_mode } : {})
            }
            let result
            try {
              result = await transport.send({
                clientId: resolvedClientId,
                userProperties: props,
                events: batch
              })
            } catch {
              result = { ok: false, retryable: true }
            }
            if (!result?.ok && result?.retryable) {
              failed = true
              break
            }
          }
          if (failed) {
            try {
              if (!fs.existsSync(fullPath)) fs.renameSync(sendingPath, fullPath)
              else fs.unlinkSync(sendingPath)
            } catch {
              // ignore
            }
          } else {
            try {
              fs.unlinkSync(sendingPath)
            } catch {
              // ignore
            }
          }
        } catch {
          // 单个孤儿文件处理失败不影响其他文件
        }
      }
    })()
    return orphanPromise
  }

  function start() {
    if (!enabled || stopped) return
    if (sessionCreated) {
      track('app_session_started', {
        process_role: processRole,
        is_first_launch: isFirstLaunch,
        first_seen_version: firstSeenVersion,
        ...(uiMode ? { ui_mode: uiMode } : {})
      })
    }
    track('process_started', {
      process_role: processRole,
      ...(uiMode ? { ui_mode: uiMode } : {}),
      ...(workerMode ? { worker_mode: workerMode } : {}),
      ...(parentRole ? { parent_role: parentRole } : {})
    })
    if (networkEnabled) {
      ensureQueueFile()
      if (!intervalTimer) {
        intervalTimer = setInterval(() => {
          void drain()
        }, flushIntervalMs)
        intervalTimer.unref?.()
      }
      void claimOrphanQueues()
    }
  }

  function recordProcessExit(exitReason = 'normal') {
    if (!enabled || exitedTracked) return
    exitedTracked = true
    track('process_exited', {
      process_role: processRole,
      uptime_ms: Math.max(0, now() - startTs),
      exit_reason: exitReason,
      ...(uiMode ? { ui_mode: uiMode } : {}),
      ...(workerMode ? { worker_mode: workerMode } : {})
    })
  }

  async function shutdown({ exitReason = 'normal', timeoutMs = 1000 } = {}) {
    if (!enabled || stopped) return true
    recordProcessExit(exitReason)
    const flushed = await flush({ timeoutMs })
    stopped = true
    if (intervalTimer) {
      clearInterval(intervalTimer)
      intervalTimer = null
    }
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
    return flushed
  }

  function reportError({
    errorSource,
    error = null,
    errorCode,
    fatal = true,
    workerMode: extraWorkerMode,
    uiMode: extraUiMode
  } = {}) {
    try {
      track('client_error', {
        process_role: processRole,
        error_source: errorSource,
        error_code: errorCode ?? classifyError(error),
        fatal: Boolean(fatal),
        ...(extraWorkerMode || workerMode ? { worker_mode: extraWorkerMode || workerMode } : {}),
        ...(extraUiMode || uiMode ? { ui_mode: extraUiMode || uiMode } : {})
      })
    } catch {
      // 错误上报自身失败时不再递归
    }
  }

  const client = {
    enabled,
    processRole,
    get clientId() {
      return resolvedClientId
    },
    get sessionId() {
      return sessionId
    },
    get queueLength() {
      return memoryQueue.length
    },
    get droppedCount() {
      return droppedCount
    },
    get outputFile() {
      return outputFile
    },
    get networkEnabled() {
      return networkEnabled
    },
    get queueFilePath() {
      return queueFile
    },
    track,
    flush,
    shutdown,
    recordProcessExit,
    start,
    reportError,
    claimOrphanQueues,
    drain
  }

  start()
  return client
}

export { classifyError }
export { validateEvent }
export { EVENT_SCHEMAS, REGISTERED_EVENT_NAMES, isRegisteredEvent } from './events.mjs'

export function installNodeErrorHandlers(client, { role = client?.processRole ?? 'main', source = role, fatal = true, onError } = {}) {
  let recording = false
  const handle = (kind) => (error) => {
    try {
      if (typeof onError === 'function') onError(kind, error)
    } catch {
      // 原日志钩子失败不影响上报
    }
    if (recording) return
    recording = true
    try {
      client?.reportError?.({ errorSource: source, error, fatal })
    } catch {
      // 防递归
    } finally {
      recording = false
    }
  }
  const onUncaught = handle('uncaughtException')
  const onRejection = handle('unhandledRejection')
  process.on('uncaughtException', onUncaught)
  process.on('unhandledRejection', onRejection)
  return () => {
    process.off('uncaughtException', onUncaught)
    process.off('unhandledRejection', onRejection)
  }
}

export { GA_ENDPOINT, GA_DEBUG_ENDPOINT, ANALYTICS_SCHEMA_VERSION }
export const __test__ = { MODULE_DIR }
