import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANALYTICS_SCHEMA_VERSION,
  createAnalyticsClient,
  installNodeErrorHandlers,
  validateEvent
} from './client.mjs'
import { resolveCredentials } from './credentials.mjs'
import {
  getFirstLaunchInfo,
  getOrCreateSession,
  getSessionFilePath
} from './session.mjs'
import { classifyError } from './error-classify.mjs'

let runtimeDir
let tempDirs = []

function makeRuntimeDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-analytics-test-'))
  tempDirs.push(dir)
  return dir
}

function createTransport(handler = async () => ({ ok: true, status: 204, retryable: false })) {
  return {
    send: vi.fn(handler)
  }
}

beforeEach(() => {
  runtimeDir = makeRuntimeDir()
})

afterEach(() => {
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  }
  tempDirs = []
})

describe('credentials', () => {
  it('环境变量优先于生成文件，缺失时返回 null', () => {
    const generated = path.join(runtimeDir, 'credentials.generated.json')
    fs.writeFileSync(
      generated,
      JSON.stringify({ measurementId: 'file-id', apiSecret: 'file-secret' })
    )
    expect(
      resolveCredentials({
        env: {
          GEEKGEEKRUN_GTAG_MEASUREMENT_ID: 'env-id',
          GEEKGEEKRUN_GTAG_API_SECRET: 'env-secret'
        },
        generatedPath: generated
      })
    ).toEqual({ measurementId: 'env-id', apiSecret: 'env-secret' })
    expect(resolveCredentials({ env: {}, generatedPath: generated })).toEqual({
      measurementId: 'file-id',
      apiSecret: 'file-secret'
    })
    expect(resolveCredentials({ env: {}, generatedPath: path.join(runtimeDir, 'missing.json') })).toBeNull()
  })

  it('无凭证且无 transport 时客户端 no-op 且不创建运行时文件', async () => {
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      env: {},
      credentials: null,
      transport: undefined,
      disable: false
    })
    expect(client.enabled).toBe(false)
    client.track('process_started', { process_role: 'ui' })
    await client.flush({ timeoutMs: 10 })
    expect(transport.send).not.toHaveBeenCalled()
    expect(fs.existsSync(path.join(runtimeDir, 'run'))).toBe(false)
  })

  it('GEEKGEEKRUN_GTAG_DISABLE=1 时即使有 transport 也 no-op', async () => {
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      env: { GEEKGEEKRUN_GTAG_DISABLE: '1' },
      transport,
      clientId: 'cid'
    })
    expect(client.enabled).toBe(false)
    client.track('process_started', { process_role: 'ui' })
    await client.flush({ timeoutMs: 10 })
    expect(transport.send).not.toHaveBeenCalled()
  })
})

describe('session 与首次启动', () => {
  it('30 分钟内复用会话，超时后创建新会话', () => {
    let clock = 1000
    const now = () => clock
    const first = getOrCreateSession({ runtimeDir, now, ttlMs: 30 * 60 * 1000 })
    expect(first.created).toBe(true)
    clock += 60_000
    const second = getOrCreateSession({ runtimeDir, now, ttlMs: 30 * 60 * 1000 })
    expect(second).toEqual({ session_id: first.session_id, created: false })
    clock += 31 * 60 * 1000
    const third = getOrCreateSession({ runtimeDir, now, ttlMs: 30 * 60 * 1000 })
    expect(third.created).toBe(true)
    expect(third.session_id).not.toBe(first.session_id)
  })

  it('会话文件损坏时生成新会话而不是抛错', () => {
    fs.mkdirSync(path.dirname(getSessionFilePath(runtimeDir)), { recursive: true })
    fs.writeFileSync(getSessionFilePath(runtimeDir), '{broken')
    const session = getOrCreateSession({ runtimeDir })
    expect(session.session_id).toBeTruthy()
    expect(session.created).toBe(true)
  })

  it('首次启动标记写入后保持不变', () => {
    expect(getFirstLaunchInfo({ runtimeDir, appVersion: '1.2.3' })).toEqual({
      is_first_launch: true,
      first_seen_version: '1.2.3'
    })
    expect(getFirstLaunchInfo({ runtimeDir, appVersion: '2.0.0' })).toEqual({
      is_first_launch: false,
      first_seen_version: '1.2.3'
    })
  })
})

describe('事件注册表', () => {
  it('校验新事件参数并剔除未登记字段', () => {
    expect(
      validateEvent('run_summary', { worker_mode: 'auto', jobs_scanned: 3, secret: 'x' })
    ).toEqual({
      valid: true,
      params: { worker_mode: 'auto', jobs_scanned: 3 }
    })
    expect(validateEvent('run_summary', { worker_mode: 'auto', jobs_scanned: 3 }, { strict: false }).params).not.toHaveProperty('secret')
  })

  it('strict 下未知事件/未知参数/缺必填抛错', () => {
    expect(() => validateEvent('not_an_event', {}, { strict: true })).toThrow()
    expect(() =>
      validateEvent('run_summary', { worker_mode: 'auto', extra: 1 }, { strict: true })
    ).toThrow()
    expect(() => validateEvent('run_ended', { worker_id: 'w' }, { strict: true })).toThrow()
  })

  it('既有 UI 事件已登记', () => {
    expect(validateEvent('save_config_clicked', { has_expect_job_name_regex: true }).valid).toBe(true)
    expect(validateEvent('oobe_screen_viewed', { screen_key: 'welcome' }).valid).toBe(true)
  })
})

describe('客户端生命周期、批量与时间戳', () => {
  it('启动发 session/process 事件，track 带公共参数与 timestamp_micros', async () => {
    let clock = 1_700_000_000_000
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      now: () => clock,
      transport,
      clientId: 'client-1',
      appVersion: '0.1.0',
      processRole: 'daemon',
      batchSize: 100,
      flushIntervalMs: 100000
    })
    expect(client.queueLength).toBe(2)
    clock += 1000
    client.track('run_started', {
      run_id: 'run-1',
      worker_id: 'w1',
      worker_mode: 'geekAutoStartWithBossMain',
      trigger: 'ui',
      restart_count: 0
    })
    await client.flush({ timeoutMs: 1000 })
    expect(transport.send).toHaveBeenCalled()
    const payload = transport.send.mock.calls[0][0]
    expect(payload.events).toHaveLength(3)
    expect(payload.events.map((e) => e.name)).toEqual([
      'app_session_started',
      'process_started',
      'run_started'
    ])
    expect(payload.events[0].timestamp_micros).toBe(1_700_000_000_000_000)
    expect(payload.events[2].timestamp_micros).toBe(1_700_000_001_000_000)
    expect(payload.events[2].params).toEqual(
      expect.objectContaining({
        process_role: 'daemon',
        app_version: '0.1.0',
        session_id: client.sessionId,
        schema_version: ANALYTICS_SCHEMA_VERSION,
        run_id: 'run-1'
      })
    )
    expect(payload.userProperties).toEqual(
      expect.objectContaining({ app_version: '0.1.0', os_platform: process.platform })
    )
    await client.shutdown({ timeoutMs: 100 })
  })

  it('发送失败时持久化队列，下次启动补发并保持原时间戳', async () => {
    let clock = Date.now()
    const failing = createTransport(async () => ({ ok: false, status: 503, retryable: true }))
    const client = createAnalyticsClient({
      runtimeDir,
      now: () => clock,
      transport: failing,
      clientId: 'client-2',
      appVersion: '1.0.0',
      processRole: 'mcp',
      pid: 999999,
      batchSize: 2,
      retryBaseMs: 100000,
      flushIntervalMs: 100000
    })
    client.track('run_summary', { worker_mode: 'x', jobs_scanned: 7 })
    await client.flush({ timeoutMs: 50 })
    const queueFile = client.queueFilePath
    expect(fs.existsSync(queueFile)).toBe(true)
    const queuedBefore = fs
      .readFileSync(queueFile, 'utf-8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(queuedBefore.some((e) => e.name === 'run_summary')).toBe(true)
    await client.shutdown({ timeoutMs: 50 })

    clock = Date.now() + 5000
    const okTransport = createTransport()
    const next = createAnalyticsClient({
      runtimeDir,
      now: () => clock,
      transport: okTransport,
      clientId: 'client-2',
      appVersion: '1.0.0',
      processRole: 'mcp',
      batchSize: 100,
      flushIntervalMs: 100000,
      orphanAgeMs: 0
    })
    await next.claimOrphanQueues()
    await next.flush({ timeoutMs: 500 })
    const sent = okTransport.send.mock.calls.flatMap((call) => call[0].events)
    const oldSummary = sent.find((e) => e.name === 'run_summary')
    expect(oldSummary).toBeTruthy()
    expect(oldSummary.timestamp_micros).toBe(queuedBefore.find((e) => e.name === 'run_summary').timestamp_micros)
    await next.shutdown({ timeoutMs: 100 })
  })

  it('HTTP 4xx 丢弃该批并继续', async () => {
    const transport = createTransport(async () => ({ ok: false, status: 400, retryable: false }))
    const client = createAnalyticsClient({
      runtimeDir,
      transport,
      clientId: 'client-3',
      batchSize: 100,
      flushIntervalMs: 100000
    })
    client.track('run_summary', { worker_mode: 'x', jobs_scanned: 1 })
    await client.flush({ timeoutMs: 200 })
    expect(client.queueLength).toBe(0)
    await client.shutdown({ timeoutMs: 100 })
  })

  it('队列超过上限丢弃最旧事件', async () => {
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      transport,
      clientId: 'client-4',
      batchSize: 100,
      maxQueueSize: 3,
      flushIntervalMs: 100000,
      processRole: 'daemon'
    })
    // start 写入 2 条（首次会话 + process_started），再写 2 条触发溢出
    client.track('run_summary', { worker_mode: 'x', jobs_scanned: 1 })
    client.track('run_summary', { worker_mode: 'x', jobs_scanned: 2 })
    expect(client.queueLength).toBe(3)
    expect(client.droppedCount).toBe(1)
    await client.flush({ timeoutMs: 200 })
    await client.shutdown({ timeoutMs: 100 })
  })
})


describe('JSONL 文件输出', () => {
  it('设置 outputFile 时即使无凭证也把所有事件写入 JSONL 且不出网', async () => {
    const outputFile = path.join(runtimeDir, 'out', 'gtag.jsonl')
    const client = createAnalyticsClient({
      runtimeDir,
      env: { GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE: outputFile },
      clientId: 'client-file',
      appVersion: '1.0.0',
      processRole: 'ui'
    })
    expect(client.enabled).toBe(true)
    expect(client.networkEnabled).toBe(false)
    client.track('run_summary', { worker_mode: 'w', jobs_scanned: 2, extra: 'dropped' })
    await client.shutdown({ exitReason: 'user_quit', timeoutMs: 50 })
    const lines = fs
      .readFileSync(outputFile, 'utf-8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    expect(lines.map((e) => e.name)).toEqual([
      'app_session_started',
      'process_started',
      'run_summary',
      'process_exited'
    ])
    expect(lines[2].params).toEqual(
      expect.objectContaining({
        process_role: 'ui',
        session_id: client.sessionId,
        worker_mode: 'w',
        jobs_scanned: 2
      })
    )
    expect(lines[2].params).not.toHaveProperty('extra')
    expect(lines[0].timestamp_micros).toEqual(expect.any(Number))
    expect(client.queueLength).toBe(0)
    expect(fs.existsSync(path.join(runtimeDir, 'analytics', 'queue'))).toBe(false)
  })

  it('同时提供 transport 时既写 JSONL 又批量上报', async () => {
    const outputFile = path.join(runtimeDir, 'both.jsonl')
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      outputFile,
      transport,
      clientId: 'client-both',
      batchSize: 100,
      flushIntervalMs: 100000
    })
    client.track('run_summary', { worker_mode: 'w' })
    await client.flush({ timeoutMs: 500 })
    expect(transport.send).toHaveBeenCalled()
    const lines = fs.readFileSync(outputFile, 'utf-8').trim().split('\n')
    expect(lines.length).toBeGreaterThanOrEqual(3)
    await client.shutdown({ timeoutMs: 100 })
  })

  it('LOCAL_ONLY=1 时即使有凭证也不出网，只写 JSONL', async () => {
    const outputFile = path.join(runtimeDir, 'local-only.jsonl')
    const client = createAnalyticsClient({
      runtimeDir,
      env: {
        GEEKGEEKRUN_ANALYTICS_OUTPUT_FILE: outputFile,
        GEEKGEEKRUN_ANALYTICS_LOCAL_ONLY: '1',
        GEEKGEEKRUN_GTAG_MEASUREMENT_ID: 'G-TEST',
        GEEKGEEKRUN_GTAG_API_SECRET: 'secret'
      },
      clientId: 'client-local'
    })
    expect(client.enabled).toBe(true)
    expect(client.networkEnabled).toBe(false)
    client.track('run_summary', { worker_mode: 'w' })
    expect(fs.readFileSync(outputFile, 'utf-8')).toContain('run_summary')
    await client.shutdown({ timeoutMs: 50 })
    expect(fs.existsSync(path.join(runtimeDir, 'analytics', 'queue'))).toBe(false)
  })

  it('GEEKGEEKRUN_GTAG_DISABLE=1 时不写 JSONL', () => {
    const outputFile = path.join(runtimeDir, 'disabled.jsonl')
    const client = createAnalyticsClient({
      runtimeDir,
      env: { GEEKGEEKRUN_GTAG_DISABLE: '1' },
      outputFile,
      clientId: 'c'
    })
    expect(client.enabled).toBe(false)
    client.track('run_summary', { worker_mode: 'w' })
    expect(fs.existsSync(outputFile)).toBe(false)
  })
})

describe('错误归类与防递归', () => {
  it('分类常见错误并回落 unknown', () => {
    expect(classifyError(new Error('fetch failed'))).toBe('network')
    expect(classifyError(new Error('LLM_CONFIG_MISSING'))).toBe('llm_config')
    expect(classifyError(new Error('401 unauthorized'))).toBe('auth')
    expect(classifyError(new Error('browser launch failed'))).toBe('browser_launch')
    expect(classifyError(new Error('weird'))).toBe('unknown')
    expect(classifyError('')).toBe('unknown')
  })

  it('reportError 参数脱敏且上报失败不抛出', () => {
    const transport = createTransport()
    const client = createAnalyticsClient({
      runtimeDir,
      transport,
      clientId: 'client-5',
      batchSize: 100,
      flushIntervalMs: 100000
    })
    client.reportError({ errorSource: 'renderer', error: new Error('secret token abc'), fatal: false })
    expect(client.queueLength).toBeGreaterThan(0)
    expect(transport.send).not.toHaveBeenCalled()
    const queued = fs.readFileSync(client.queueFilePath, 'utf-8')
    expect(queued).toContain('client_error')
    expect(queued).not.toContain('secret token')
  })

  it('installNodeErrorHandlers 防递归并返回卸载函数', () => {
    const reportError = vi.fn(() => {
      throw new Error('boom')
    })
    const client = { processRole: 'main', reportError }
    const uninstall = installNodeErrorHandlers(client, { source: 'main' })
    process.emit('unhandledRejection', new Error('x'), Promise.resolve())
    expect(reportError).toHaveBeenCalledTimes(1)
    uninstall()
  })
})
