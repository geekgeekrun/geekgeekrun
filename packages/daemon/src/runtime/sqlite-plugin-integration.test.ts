/**
 * sqlite-plugin ↔ daemon 真进程集成测试。
 *
 * 这是数据面最顶层的一条验证：起真实 daemon 子进程 → 等 daemon.lock 落盘 →
 * 从 sqlite-plugin 的公开 API 调 handlers 函数（它们内部经 daemon-client.ts
 * 读 daemon.lock、发 fetch）→ 验证数据真的经 HTTP 写进了 SQLite，再经 HTTP 读回来。
 *
 * 与 equivalence.test.ts（直调 service，跳过 HTTP/NestJS）和
 * records.controller.e2e.test.ts（NestFactory 同进程）的区别：
 *   — 这里 sqlite-plugin **完全不 import daemon 内部模块**；
 *   — 依赖真实的进程间通信（lock 文件 + localhost HTTP）；
 *   — 跟 worker 进程的真实行为一模一样。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// daemon/src/runtime → 往上 2 级 = packages/daemon/
const daemonDistEntry = pathToFileURL(path.join(__dirname, '..', '..', 'dist', 'index.js')).href
// 往上 4 级 = repo root → packages/sqlite-plugin/dist/handlers.js
const sqlitePluginDistHandlers = path.join(__dirname, '..', '..', '..', '..', 'packages', 'sqlite-plugin', 'dist', 'handlers.js')
const lockFilePath = path.join(os.tmpdir(), `ggr-integration-${Date.now()}`, 'run', 'daemon.lock')
const runtimeDir = path.dirname(path.dirname(lockFilePath))

let daemon: ChildProcess | null = null
let daemonToken = ''
let handlers: any

/** 起 daemon 子进程，等待 lock 文件落盘并从中读端口+token */
async function spawnDaemon(): Promise<void> {
  const script = `
    import(${JSON.stringify(daemonDistEntry)}).then(async (m) => {
      const started = await m.startSingletonDaemonService({
        version: '0.0.0-it',
        lockFilePath: ${JSON.stringify(lockFilePath)},
        keepAlive: true
      })
      if (started.outcome === 'serving') {
        process.stdout.write(JSON.stringify({ outcome: 'serving', port: started.handle.port }) + '\\n')
      } else {
        process.stdout.write(JSON.stringify({ outcome: 'error', reason: started.reason }) + '\\n')
        process.exit(1)
      }
    }).catch((err) => {
      process.stdout.write(JSON.stringify({ outcome: 'error', reason: String(err?.message) }) + '\\n')
      process.exit(1)
    })
  `
  daemon = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GEEKGEEKRUN_HOME: runtimeDir }
  })

  // 等 port 从 stdout 吐出来
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('daemon 10s 内没起来')), 10_000)
    daemon!.stdout!.on('data', (chunk) => {
      try {
        const line = chunk.toString().trim().split('\n').pop()!
        const parsed = JSON.parse(line)
        if (parsed.outcome === 'serving') {
          clearTimeout(timer)
          resolve()
        } else {
          clearTimeout(timer)
          reject(new Error(`daemon 启动失败: ${parsed.reason}`))
        }
      } catch { /* 可能是进程多吐了日志，等下一行 */ }
    })
    daemon!.stderr!.on('data', () => {})
  })

  // 等 lock 文件真写好、从里面读 token
  await new Promise<void>((resolve, reject) => {
    const start = Date.now()
    const tick = () => {
      if (fs.existsSync(lockFilePath)) {
        try {
          const lock = JSON.parse(fs.readFileSync(lockFilePath, 'utf-8'))
          if (lock.token) {
            daemonToken = lock.token
            resolve()
            return
          }
        } catch { /* JSON 还没写完整 */ }
      }
      if (Date.now() - start > 5000) { reject(new Error('lock 文件 5s 内没写好 token')) }
      setTimeout(tick, 50)
    }
    tick()
  })
}

beforeAll(async () => {
  fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
  await spawnDaemon()
  await new Promise((r) => setTimeout(r, 200))

  // 动态 import sqlite-plugin handlers——环境变量必须在 import 之前设好
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  handlers = await import(pathToFileURL(sqlitePluginDistHandlers).href)
}, 15_000)

afterAll(async () => {
  if (daemon && daemon.exitCode === null) {
    daemon.kill('SIGTERM')
  }
  daemon = null
  await new Promise((r) => setTimeout(r, 300))
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

// ─── 真 sqlite-plugin → 真 daemon HTTP 测试 ────────────────────────

describe('sqlite-plugin handlers 真调 daemon（HTTP 端到端）', () => {
  it('saveJobHireStatusRecord → getJobHireStatusRecord 完整写读回路', async () => {
    const jobId = `it-${Date.now()}`
    await handlers.saveJobHireStatusRecord(null, {
      encryptJobId: jobId,
      hireStatus: 1,
      lastSeenDate: new Date().toISOString()
    })

    const result = await handlers.getJobHireStatusRecord(null, jobId)
    expect(result).not.toBeNull()
    expect(result.encryptJobId).toBe(jobId)
    expect(result.hireStatus).toBe(1)
  }, 10_000)

  it('saveChatMessageRecord 批量写入', async () => {
    const records = [
      { encryptFromUserId: 'u1', encryptToUserId: 'u2', text: 'hello' },
      { encryptFromUserId: 'u2', encryptToUserId: 'u1', text: 'hi' }
    ]
    await handlers.saveChatMessageRecord(null, records)
  }, 10_000)

  it('saveGptCompletionRequestRecord 批量写入（NOT NULL 字段全覆盖）', async () => {
    const records = [{
      providerCompleteApiUrl: 'https://api.test.com/v1',
      model: 'test-model',
      requestStartTime: new Date().toISOString(),
      hasError: false,
      errorMessage: ''
    }]
    await handlers.saveGptCompletionRequestRecord(null, records)
  }, 10_000)

  it('getJobHireStatusRecord 查不存在的 id 返回 null', async () => {
    const result = await handlers.getJobHireStatusRecord(null, 'definitely-not-exist')
    expect(result).toBeNull()
  }, 10_000)
})

describe('sqlite-plugin → daemon 鉴权 — daemon-client 能感知对端异常', () => {
  it('手动改 daemon.lock 端口 → 按既定策略告警并返回 null，不抛回任务主流程', async () => {
    const backup = fs.readFileSync(lockFilePath, 'utf-8')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      fs.writeFileSync(lockFilePath, JSON.stringify({ port: 1, token: daemonToken }))
      await expect(
        handlers.getJobHireStatusRecord(null, 'any-id')
      ).resolves.toBeNull()
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
      fs.writeFileSync(lockFilePath, backup)
    }
  }, 10_000)
})
