import { app, BrowserWindow } from 'electron'
import { trackWindowLifecycle } from '../utils/gtag/window-lifecycle'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { runCommon } from './run-common'
import { buildBossConfigFromPayload } from './boss-config-from-ui'
import {
  buildMockServerLaunch,
  buildPreviewWindowUrl,
  buildSimulationExtraEnv,
  resolveMockPackageDirFrom
} from './mock-preview-launch'
import { createMockRunStateClient } from './mock-preview-run-state'

type MockServer = {
  baseUrl: string
  port: number
  /** 预览页读的配置：跟随配置页表单变化 */
  configPath: string
  /** 模拟运行的不可变快照：worker 与运行期预览都读它 */
  runConfigPath: string
  tempDir: string
  child: ChildProcess
  logs: string[]
}

let mockServer: MockServer | null = null
let previewWindow: BrowserWindow | null = null
const mockRunState = createMockRunStateClient({
  getBaseUrl: () => mockServer?.baseUrl ?? null
})

function resolveMockPackageDir(): string | null {
  return resolveMockPackageDirFrom({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    appPath: app.getAppPath(),
    cwd: process.cwd()
  })
}

/** 预览页随包分发；开发环境用源码目录里的 Vite，正式包用本地服务 bundle。 */
export function isMockPreviewSupported(): boolean {
  return resolveMockPackageDir() !== null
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

function writeBossConfigFile(configPath: string, payload: Record<string, unknown>): void {
  const config = buildBossConfigFromPayload(payload)
  fs.mkdirSync(path.dirname(configPath), { recursive: true })
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2))
}

function writePreviewConfig(configPath: string, payload: Record<string, unknown>): void {
  writeBossConfigFile(configPath, payload)
}

function writeRunConfigSnapshot(configPath: string, payload: Record<string, unknown>): void {
  writeBossConfigFile(configPath, payload)
}

/** worker 退出时恢复预览页；守护进程自动重启时保持运行态。 */
export function notifySimulationWorkerExited(message?: { restarting?: boolean }): void {
  mockRunState.notifyWorkerExited(message)
}

/**
 * 当前退出/在跑的 worker 是否来自「模拟运行」。
 *
 * 模拟运行与真实开聊共用 `geekAutoStartWithBossMain`，渲染层无法从
 * `worker-exited` 里分辨；由启动方在退出事件上打标，渲染层据此决定是否提示
 * 「模拟运行结束」。
 */
export function isSimulationWorkerRunning(): boolean {
  return mockRunState.isRunning()
}

/**
 * 真实开聊实际启动时清掉模拟运行状态。
 *
 * 若上一次模拟运行的退出事件没有被观察到（启动后立刻失败等竞态），本地状态
 * 会残留为「模拟运行中」；此后真实开聊结束就会被误标成模拟运行结束。
 */
export function clearSimulationRunState(): void {
  void mockRunState.setRunning(false)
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
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-mock-preview-'))
  const configPath = path.join(tempDir, 'boss.json')
  const runConfigPath = path.join(tempDir, 'run-boss.json')
  writePreviewConfig(configPath, payload)

  const port = await getFreePort()
  const baseUrl = `http://127.0.0.1:${port}`
  const logs: string[] = []
  const launch = buildMockServerLaunch({
    isPackaged: app.isPackaged,
    mockPackageDir,
    port,
    configPath,
    runConfigPath
  })

  const child = spawn(launch.command, launch.args, {
    cwd: mockPackageDir,
    env: launch.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32'
  })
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

  mockServer = { baseUrl, port, configPath, runConfigPath, tempDir, child, logs }
  return mockServer
}

export async function openMockPreviewWindow(
  payload: Record<string, unknown>,
  options: { simulate?: boolean } = {}
): Promise<void> {
  if (!isMockPreviewSupported()) {
    throw new Error('该功能仅在开发环境可用（未找到 mock-boss-site）')
  }
  const server = await ensureMockServer(payload)
  const url = buildPreviewWindowUrl(server.baseUrl, { simulate: options.simulate === true })

  if (previewWindow && !previewWindow.isDestroyed()) {
    await previewWindow.loadURL(url)
    previewWindow.show()
    previewWindow.focus()
    return
  }

  previewWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    title: 'Mock BOSS - 测试筛选条件',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  trackWindowLifecycle(previewWindow, 'mock-preview')
  previewWindow.on('closed', () => {
    previewWindow = null
  })
  await previewWindow.loadURL(url)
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
  // 预览表单立即跟随当前配置；worker 读的快照要等确认没有同名任务后再写，
  // 否则第二次点击会把正在运行实例的快照覆盖掉。
  writePreviewConfig(server.configPath, payload)

  try {
    return await runCommon({
      mode: 'geekAutoStartWithBossMain',
      createRunRecord: false,
      extraEnv: buildSimulationExtraEnv({
        baseUrl: server.baseUrl,
        runConfigPath: server.runConfigPath
      }),
      beforeStart: async () => {
        writeRunConfigSnapshot(server.runConfigPath, payload)
        await mockRunState.setRunning(true)
      }
    })
  } catch (err) {
    // 启动失败时把预览从运行态恢复，避免进度视图一直挂着
    await mockRunState.setRunning(false)
    throw err
  }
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
