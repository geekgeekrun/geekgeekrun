import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { bootstrapDaemonService, type DaemonServiceHandle } from '@geekgeekrun/daemon'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'
import { DaemonClient } from './daemon-client.js'

/**
 * 入口级 E2E：**真的 spawn `dist/index.js`**，走 stdio JSON-RPC。
 *
 * 为什么必须补这条：
 *   之前的 40 条测试全都注入 lockFilePath、在进程内直接调 client / handler，
 *   于是入口层的三个问题（ESM 下 `__dirname` 未定义、锁文件读错目录、
 *   拉起路径算错）一个都暴露不出来——测试全绿，但 `node dist/index.js` 启动即崩。
 *
 * 这条测试覆盖：
 *   1. 子进程能正常启动并完成 MCP initialize（不再 ReferenceError）；
 *   2. 能从 `$GEEKGEEKRUN_HOME/run/daemon.lock` 找到守护进程（锁路径一致）；
 *   3. tools/list 与 tools/call 真的可用；
 *   4. 被 SIGKILL 时，它启动的任务由守护进程按 WS 会话回收（KI-12）。
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const distEntry = path.resolve(here, '..', 'dist', 'index.js')

const savedEnv = {
  [RUNTIME_DIR_ENV_KEY]: process.env[RUNTIME_DIR_ENV_KEY],
  GEEKGEEKRUN_UI_ENTRY_ARGS: process.env.GEEKGEEKRUN_UI_ENTRY_ARGS,
  GEEKGEEKRUN_KNOWN_WORKER_COMMAND: process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND
}

let tempDir: string
let daemon: DaemonServiceHandle
let lockFilePath: string
let client: Client
let transport: StdioClientTransport
let stderrChunks: string[] = []

function textOf(result: unknown): string {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? []
  return content
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('\n')
}

function childEnv(): Record<string, string> {
  const base = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  return {
    ...base,
    [RUNTIME_DIR_ENV_KEY]: tempDir,
    // 测试里没有 Electron：入口参数改成一个常驻 node 脚本。
    // 走的仍然是 /api/tasks/known → resolveKnownWorkerLaunch → spawn 的真实路径。
    GEEKGEEKRUN_UI_ENTRY_ARGS: JSON.stringify(['-e', 'setInterval(() => {}, 1000)', '--']),
    GEEKGEEKRUN_KNOWN_WORKER_COMMAND: process.execPath,
    GGR_MCP_WRITE_ENABLED: 'true'
  }
}

async function waitFor(predicate: () => Promise<boolean>, timeoutMs = 5_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return false
}

beforeAll(async () => {
  if (!fs.existsSync(distEntry)) {
    throw new Error(
      `缺少 ${distEntry}。先执行 pnpm --filter @geekgeekrun/mcp-server build 再跑测试。`
    )
  }

  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-entry-'))
  process.env[RUNTIME_DIR_ENV_KEY] = tempDir
  process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = JSON.stringify(['-e', 'setInterval(() => {}, 1000)', '--'])
  process.env.GEEKGEEKRUN_KNOWN_WORKER_COMMAND = process.execPath
  lockFilePath = path.join(tempDir, 'run', 'daemon.lock')

  daemon = await bootstrapDaemonService({
    version: '0.0.0-entrypoint',
    lockFilePath,
    keepAlive: true
  })

  transport = new StdioClientTransport({
    command: process.execPath,
    args: [distEntry],
    env: childEnv(),
    stderr: 'pipe'
  })
  stderrChunks = []
  transport.stderr?.on('data', (chunk) => stderrChunks.push(String(chunk)))

  client = new Client({ name: 'ggr-entrypoint-test', version: '0.0.0' })
  await Promise.race([
    client.connect(transport),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`MCP 启动超时。stderr:\n${stderrChunks.join('')}`)), 10_000)
    )
  ])
})

afterAll(async () => {
  try {
    await client?.close()
  } catch {
    /* 可能已被 SIGKILL */
  }
  try {
    await daemon?.close()
  } catch {
    /* 已关 */
  }
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('MCP 入口（真实子进程）', () => {
  it('能完成 initialize 并列出工具：7 个只读 + 7 个写类', async () => {
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name).sort()
    expect(names).toEqual(
      [
        'configure_filters',
        'get_config',
        'get_startup_state',
        'get_task_status',
        'list_schedules',
        'list_tasks',
        'query_chat_records',
        'query_job_library',
        'start_task',
        'stop_task',
        'update_config',
        'upsert_schedule',
        'ensure_skill_version',
        'import_resumes'
      ].sort()
    )
    // tail_logs 依赖的端点不存在，必须不出现
    expect(names).not.toContain('tail_logs')

    // start_task 不能再暴露 command/args——否则又是任意命令逃生舱
    const startTask = tools.find((t) => t.name === 'start_task')
    expect(startTask).toBeDefined()
    const inputKeys = Object.keys(
      (startTask!.inputSchema as { properties?: Record<string, unknown> }).properties ?? {}
    )
    expect(inputKeys.sort()).toEqual(['persistent', 'workerId'])
  })

  it('tools/call 能真的打通守护进程', async () => {
    const res = await client.callTool({ name: 'list_tasks', arguments: {} })
    const text = textOf(res)
    expect(text.startsWith('Error:')).toBe(false)
    expect(JSON.parse(text)).toEqual({ workers: expect.any(Array) })
  })

  it('短命任务退出后，get_task_status 能读到会话缓存的退出原因（KI-48）', async () => {
    const prevEntryArgs = process.env.GEEKGEEKRUN_UI_ENTRY_ARGS
    // 用一个 150ms 后正常退出的进程替代真实 worker；仍走 /api/tasks/known → spawn 的真实路径
    process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = JSON.stringify([
      '-e',
      'setTimeout(() => process.exit(0), 150)',
      '--'
    ])
    try {
      const started = textOf(
        await client.callTool({
          name: 'start_task',
          arguments: { workerId: 'geekAutoStartWithBossMain' }
        })
      )
      expect(started.startsWith('Error:'), started.slice(0, 300)).toBe(false)

      let exitedPayload: Record<string, unknown> | null = null
      const sawExit = await waitFor(async () => {
        const text = textOf(
          await client.callTool({
            name: 'get_task_status',
            arguments: { workerId: 'geekAutoStartWithBossMain' }
          })
        )
        if (text.startsWith('Error:')) return false
        const parsed = JSON.parse(text) as Record<string, unknown>
        if (parsed.status !== 'exited') return false
        exitedPayload = parsed
        return true
      }, 5_000)

      expect(sawExit, `未读到退出原因。stderr:\n${stderrChunks.join('')}`).toBe(true)
      expect(exitedPayload).toMatchObject({
        workerId: 'geekAutoStartWithBossMain',
        status: 'exited',
        source: 'session-cache',
        lastExit: { code: 'NORMAL' }
      })
    } finally {
      if (prevEntryArgs === undefined) delete process.env.GEEKGEEKRUN_UI_ENTRY_ARGS
      else process.env.GEEKGEEKRUN_UI_ENTRY_ARGS = prevEntryArgs
    }
  })

  it('SIGKILL 后，它启动的非常驻任务由守护进程回收（KI-12）', async () => {
    const daemonClient = new DaemonClient({ lockFilePath })
    expect(daemonClient.connect()).toBe(true)
    expect(await daemonClient.ping()).toBe(true)

    const started = textOf(
      await client.callTool({
        name: 'start_task',
        arguments: { workerId: 'geekAutoStartWithBossMain' }
      })
    )
    expect(started.startsWith('Error:'), started.slice(0, 300)).toBe(false)

    // 等任务真的起来，并确认 owner 是 WS 会话下发的 session:<id>，不是客户端自编的
    const sawRunning = await waitFor(async () => {
      const { workers } = await daemonClient.listTasks()
      const worker = workers.find((w) => w.workerId === 'geekAutoStartWithBossMain')
      if (!worker) return false
      expect(worker.owner).toMatch(/^session:[0-9a-f-]{8,}$/i)
      expect(worker.persistent).toBe(false)
      return true
    })
    expect(sawRunning, `任务未启动。stderr:\n${stderrChunks.join('')}`).toBe(true)

    const pid = transport.pid
    expect(pid).toBeTypeOf('number')
    process.kill(pid!, 'SIGKILL')

    const reclaimed = await waitFor(async () => {
      const { workers } = await daemonClient.listTasks()
      return !workers.some((w) => w.workerId === 'geekAutoStartWithBossMain')
    })
    expect(reclaimed, 'SIGKILL 后任务仍在——WS 会话回收没有生效').toBe(true)
  })
})
