import { app, BrowserWindow } from 'electron'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { runCommon } from './run-common'
import { buildBossConfigFromPayload } from './boss-config-from-ui'

type MockServer = {
  baseUrl: string
  port: number
  configPath: string
  tempDir: string
  child: ChildProcess
  logs: string[]
}

let mockServer: MockServer | null = null
let previewWindow: BrowserWindow | null = null

function resolveMockPackageDir(): string | null {
  const candidates = [
    path.resolve(app.getAppPath(), '..', 'mock-boss-site'),
    path.resolve(process.cwd(), 'packages', 'mock-boss-site')
  ]
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir
  }
  return null
}

/** 该功能依赖仓库里的 mock-boss-site 源码；打包产物里没有它。 */
export function isMockPreviewSupported(): boolean {
  return !app.isPackaged && resolveMockPackageDir() !== null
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

function writePreviewConfig(configPath: string, payload: Record<string, unknown>): void {
  const config = buildBossConfigFromPayload(payload)
  fs.mkdirSync(path.dirname(configPath), { recursive: true })
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2))
}

async function stopProcessTree(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    return
  }
  if (!child.pid) return
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    // 可能已经退出
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 3_000)
    child.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  if (child.exitCode === null) {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      // 可能已经退出
    }
  }
}

export async function stopMockServer(): Promise<void> {
  const server = mockServer
  mockServer = null
  if (server) {
    await stopProcessTree(server.child)
    try {
      fs.rmSync(server.tempDir, { recursive: true, force: true })
    } catch {
      // 临时目录删不掉不影响主流程
    }
  }
}

async function waitForMockServer(baseUrl: string, child: ChildProcess): Promise<void> {
  const deadline = Date.now() + 30_000
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`mock 站点提前退出（code ${child.exitCode}）`)
    }
    try {
      const response = await fetch(`${baseUrl}/mock/state`)
      if (response.ok) {
        const state = (await response.json()) as { total?: number }
        if ((state.total ?? 0) > 0) return
      }
    } catch {
      // 还没起来
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error('等待 mock 站点就绪超时')
}

async function ensureMockServer(payload: Record<string, unknown>): Promise<MockServer> {
  if (mockServer && mockServer.child.exitCode === null) {
    writePreviewConfig(mockServer.configPath, payload)
    return mockServer
  }
  await stopMockServer()

  const mockPackageDir = resolveMockPackageDir()
  if (!mockPackageDir) {
    throw new Error('未找到 packages/mock-boss-site，该功能仅在开发环境可用')
  }
  const requireFromMock = createRequire(path.join(mockPackageDir, 'package.json'))
  const viteBin = path.join(
    path.dirname(requireFromMock.resolve('vite/package.json')),
    'bin',
    'vite.js'
  )

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mock-preview-'))
  const configPath = path.join(tempDir, 'boss.json')
  writePreviewConfig(configPath, payload)

  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const logs: string[] = []
  const child = spawn(
    process.execPath,
    [
      viteBin,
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
        ELECTRON_RUN_AS_NODE: '1',
        MOCK_BOSS_CONFIG: configPath,
        // 「测试筛选条件」一页最多加载 500 个职位（mock 读库默认只取 300）
        MOCK_JOBS_COUNT: '500'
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

  try {
    await waitForMockServer(baseUrl, child)
  } catch (err) {
    await stopProcessTree(child)
    fs.rmSync(tempDir, { recursive: true, force: true })
    throw new Error(
      `启动 mock 站点失败：${err instanceof Error ? err.message : err}\n${logs.join('')}`
    )
  }

  mockServer = { baseUrl, port, configPath, tempDir, child, logs }
  return mockServer
}

export async function openMockPreviewWindow(payload: Record<string, unknown>): Promise<void> {
  if (!isMockPreviewSupported()) {
    throw new Error('该功能仅在开发环境可用（未找到 mock-boss-site）')
  }
  const server = await ensureMockServer(payload)

  if (previewWindow && !previewWindow.isDestroyed()) {
    previewWindow.webContents.reload()
    previewWindow.show()
    previewWindow.focus()
    return
  }

  previewWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    title: 'Mock BOSS - 测试筛选条件',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  previewWindow.on('closed', () => {
    previewWindow = null
  })
  await previewWindow.loadURL(`${server.baseUrl}/web/geek/jobs?live=1`)
}

/** 配置页改动时调用；预览页会轮询 /mock/filter-preview 自动刷新。 */
export function updateMockPreviewConfig(payload: Record<string, unknown>): boolean {
  if (!mockServer || !previewWindow || previewWindow.isDestroyed()) return false
  writePreviewConfig(mockServer.configPath, payload)
  return true
}

export async function startMockSimulation(
  payload: Record<string, unknown>
): Promise<{ runRecordId?: number; isAlreadyRunning?: boolean }> {
  if (!isMockPreviewSupported()) {
    throw new Error('该功能仅在开发环境可用（未找到 mock-boss-site）')
  }
  const server = await ensureMockServer(payload)
  writePreviewConfig(server.configPath, payload)

  return runCommon({
    mode: 'geekAutoStartWithBossMain',
    createRunRecord: false,
    extraEnv: {
      GEEKGEEKRUN_MOCK_BOSS_URL: server.baseUrl,
      GEEKGEEKRUN_BOSS_CONFIG_OVERRIDE: server.configPath,
      GEEKGEEKRUN_DRY_RUN: '1',
      GEEKGEEKRUN_SKIP_LOGIN_CHECK: '1'
    }
  })
}

app.on('before-quit', () => {
  void stopMockServer()
})

// Ctrl-C / 崩溃退出时 before-quit 不一定触发；同步做一次兜底，避免遗留 Vite 进程
process.on('exit', () => {
  const child = mockServer?.child
  if (!child?.pid) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM')
    } catch {
      // 已经退出
    }
  }
})
