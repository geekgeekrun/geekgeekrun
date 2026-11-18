import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(currentDir, '..', '..')
const mockPackageDir = path.join(repoRoot, 'packages', 'mock-boss-site')
const requireFromMock = createRequire(path.join(mockPackageDir, 'package.json'))

export type MockBossState = {
  source: 'db' | 'json' | 'error'
  total: number
  error: string | null
  chatRequests: number
  notSuitRequests: number
  lastChatJobId: string | null
}

export type MockBossSite = {
  baseUrl: string
  port: number
  state: () => Promise<MockBossState>
  reset: () => Promise<void>
  stop: () => Promise<void>
  logs: () => string
}

function resolveViteBin(): string {
  const packageJsonPath = requireFromMock.resolve('vite/package.json')
  return path.join(path.dirname(packageJsonPath), 'bin', 'vite.js')
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('无法分配 mock 站点端口')))
        return
      }
      server.close(() => resolve(address.port))
    })
  })
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<void> {
  if (child.exitCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else if (child.pid) {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      // 可能已经退出
    }
  }
  await waitForExit(child, 3_000)
  if (child.exitCode === null && child.pid) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // 可能已经退出
      }
    }
    await waitForExit(child, 3_000)
  }
}

/**
 * 启动 mock BOSS 站点（Vite dev server）。
 *
 * 固定 `MOCK_JOBS_SOURCE=json`：E2E 使用隔离运行时目录，数据库是空的，
 * 必须走仓库内置的 `data/jobs.json`（50 条脱敏职位）。
 */
export async function startMockBossSite(
  options: { jobsPath?: string } = {}
): Promise<MockBossSite> {
  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const logs: string[] = []
  const child = spawn(
    process.execPath,
    [
      resolveViteBin(),
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
      '--clearScreen',
      'false'
    ],
    {
      cwd: mockPackageDir,
      env: {
        ...process.env,
        MOCK_JOBS_SOURCE: 'json',
        ...(options.jobsPath ? { MOCK_JOBS_JSON_PATH: options.jobsPath } : {}),
        // 即使有人改了 MOCK_JOBS_SOURCE，也不要读到开发者的真实职位库
        GEEKGEEKRUN_HOME: path.join(os.tmpdir(), `ggr-mock-e2e-empty-${process.pid}`)
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32'
    }
  )

  const appendLog = (chunk: Buffer): void => {
    logs.push(chunk.toString())
    if (logs.length > 200) logs.shift()
  }
  child.stdout?.on('data', appendLog)
  child.stderr?.on('data', appendLog)

  const state = async (): Promise<MockBossState> => {
    const response = await fetch(`${baseUrl}/mock/state`)
    if (!response.ok) {
      throw new Error(`mock 站点状态接口返回 ${response.status}`)
    }
    return (await response.json()) as MockBossState
  }

  const reset = async (): Promise<void> => {
    const response = await fetch(`${baseUrl}/mock/reset`, { method: 'POST' })
    if (!response.ok) {
      throw new Error(`mock 站点重置接口返回 ${response.status}`)
    }
  }

  const stop = (): Promise<void> => stopProcess(child)

  try {
    const deadline = Date.now() + 30_000
    let lastError: unknown = null
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`mock 站点提前退出（code ${child.exitCode}）`)
      }
      try {
        const current = await state()
        if (current.source === 'json' && current.total > 0) {
          return { baseUrl, port, state, reset, stop, logs: () => logs.join('') }
        }
        lastError = new Error(
          `mock 站点数据源不对：source=${current.source}, total=${current.total}`
        )
      } catch (err) {
        lastError = err
      }
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
    throw lastError instanceof Error ? lastError : new Error('等待 mock 站点就绪超时')
  } catch (err) {
    await stop()
    throw new Error(
      `[e2e] mock 站点启动失败：${err instanceof Error ? err.message : err}\n${logs.join('')}`
    )
  }
}

/**
 * 写入 <runtimeDir>/config/boss.json：默认配置 + 针对 mock E2E 的覆盖。
 */
export function seedBossConfig(
  runtimeDir: string,
  overrides: Record<string, unknown> = {}
): void {
  const templatePath = path.join(
    repoRoot,
    'packages',
    'geek-auto-start-chat-with-boss',
    'default-config-file',
    'boss.json'
  )
  const config = { ...JSON.parse(fs.readFileSync(templatePath, 'utf8')), ...overrides }
  const configDir = path.join(runtimeDir, 'config')
  fs.mkdirSync(configDir, { recursive: true })
  fs.writeFileSync(path.join(configDir, 'boss.json'), JSON.stringify(config, null, 2))
}
