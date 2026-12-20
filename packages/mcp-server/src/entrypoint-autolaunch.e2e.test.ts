import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { RUNTIME_DIR_ENV_KEY } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 入口级 E2E（自动拉起）：不预先启动守护进程。
 *
 * 这条覆盖 `tryLaunchDaemon()` 的真实路径：`resolveDaemonEntry()` 找到
 * `packages/daemon/dist/index.js`、spawn、等锁文件、连上。
 * 之前的路径算错了一级（dist → packages，而不是仓库根），所以永远找不到入口。
 *
 * 前置：`pnpm --filter @geekgeekrun/daemon build`（`pnpm i` 的 postinstall 也会构建）。
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const mcpEntry = path.resolve(here, '..', 'dist', 'index.js')
const daemonEntry = path.resolve(here, '..', '..', 'daemon', 'dist', 'index.js')

const savedEnv = { [RUNTIME_DIR_ENV_KEY]: process.env[RUNTIME_DIR_ENV_KEY] }
let tempDir: string
let client: Client | null = null
let transport: StdioClientTransport | null = null
let daemonPid: number | null = null
let stderrChunks: string[] = []

function childEnv(): Record<string, string> {
  const base = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)
  )
  return {
    ...base,
    [RUNTIME_DIR_ENV_KEY]: tempDir,
    GGR_MCP_WRITE_ENABLED: 'false'
  }
}

beforeAll(async () => {
  if (!fs.existsSync(mcpEntry)) {
    throw new Error(`缺少 ${mcpEntry}。先执行 pnpm --filter @geekgeekrun/mcp-server build。`)
  }
  if (!fs.existsSync(daemonEntry)) {
    throw new Error(`缺少 ${daemonEntry}。先执行 pnpm --filter @geekgeekrun/daemon build。`)
  }

  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mcp-autolaunch-'))
  process.env[RUNTIME_DIR_ENV_KEY] = tempDir

  transport = new StdioClientTransport({
    command: process.execPath,
    args: [mcpEntry],
    env: childEnv(),
    stderr: 'pipe'
  })
  stderrChunks = []
  transport.stderr?.on('data', (chunk) => stderrChunks.push(String(chunk)))

  client = new Client({ name: 'ggr-autolaunch-test', version: '0.0.0' })
  await Promise.race([
    client.connect(transport),
    new Promise((_, reject) =>
      setTimeout(
        () => reject(new Error(`MCP 自动拉起超时。stderr:\n${stderrChunks.join('')}`)),
        15_000
      )
    )
  ])

  // MCP 拉起守护进程后，锁文件应出现在**运行时目录**（不是 os.tmpdir() 顶层）
  const lockPath = path.join(tempDir, 'run', 'daemon.lock')
  expect(fs.existsSync(lockPath), `锁文件不在预期位置；stderr:\n${stderrChunks.join('')}`).toBe(
    true
  )
  daemonPid = (JSON.parse(fs.readFileSync(lockPath, 'utf-8')) as { pid: number }).pid
})

afterAll(async () => {
  try {
    await client?.close()
  } catch {
    /* 可能已断开 */
  }
  if (daemonPid) {
    try {
      process.kill(daemonPid, 'SIGKILL')
    } catch {
      /* 已退出（空转） */
    }
  }
  if (transport?.pid) {
    try {
      process.kill(transport.pid, 'SIGKILL')
    } catch {
      /* 已退出 */
    }
  }
  if (savedEnv[RUNTIME_DIR_ENV_KEY] === undefined) delete process.env[RUNTIME_DIR_ENV_KEY]
  else process.env[RUNTIME_DIR_ENV_KEY] = savedEnv[RUNTIME_DIR_ENV_KEY]
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true })
})

describe('MCP 自动拉起守护进程', () => {
  it('守护进程未运行时，入口能找到并拉起它，随后工具可用', async () => {
    const { tools } = await client!.listTools()
    expect(tools.map((t) => t.name)).toContain('list_tasks')

    const result = await client!.callTool({ name: 'list_tasks', arguments: {} })
    const text = (result as { content?: Array<{ type: string; text?: string }> }).content
      ?.filter((c) => c.type === 'text')
      .map((c) => c.text ?? '')
      .join('\n')
    expect(text?.startsWith('Error:'), text?.slice(0, 300)).toBe(false)
    expect(JSON.parse(text!)).toEqual({ workers: expect.any(Array) })
  })

  it('stdio 关闭后进程退出，不留下挂着 WS 会话的孤儿', async () => {
    const pid = transport!.pid
    expect(pid).toBeTypeOf('number')

    await client!.close()

    const deadline = Date.now() + 3_000
    let alive = true
    while (Date.now() < deadline) {
      try {
        process.kill(pid!, 0)
        await new Promise((r) => setTimeout(r, 50))
      } catch {
        alive = false
        break
      }
    }
    expect(alive, 'stdio 关闭后 MCP 进程仍然活着').toBe(false)
  })
})
