import {
  test as base,
  _electron as electron,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(currentDir, '..', '..')
const uiPackageDir = path.join(repoRoot, 'packages', 'ui')

// electron-vite 构建产物入口（见 packages/ui/package.json "main"）
const mainEntry = path.join(uiPackageDir, 'out', 'main', 'index.js')
const rendererEntry = path.join(uiPackageDir, 'out', 'renderer', 'index.html')

// electron-builder --dir 打包产物（Windows）。见 electron-builder.yml：win.executableName=geekgeekrun
const packagedExeCandidates = [
  path.join(uiPackageDir, 'dist', 'win-unpacked', 'geekgeekrun.exe'),
  path.join(uiPackageDir, 'dist', 'mac', 'GeekGeekRun.app', 'Contents', 'MacOS', 'GeekGeekRun'),
  path.join(uiPackageDir, 'dist', 'linux-unpacked', 'geekgeekrun')
]

// 从 ui 包解析 electron 可执行文件路径（electron npm 包在非 electron 环境 require 时返回 exe 路径）
const requireFromUi = createRequire(path.join(uiPackageDir, 'noop.js'))
const electronExecutable = requireFromUi('electron') as unknown as string

type LaunchTarget = {
  executablePath: string
  /** 传给 Electron 的参数（不含 --user-data-dir，由 launch 时补上） */
  baseArgs: string[]
  mode: 'packaged' | 'unpackaged'
}

/**
 * 选择启动目标。
 *
 * 重要背景（本仓库特有的坑）：
 *   生产构建（out/main/index.js）在主进程启动时会 `await launchDaemon()`，其守护进程
 *   通过 `spawn(process.argv[0], ['--mode=launchDaemon'])` 自我拉起。该命令仅在
 *   **打包后的可执行文件**（argv[0] 即应用 exe）下成立；若用
 *   `electron out/main/index.js` 方式运行，argv[0] 是裸 electron.exe，
 *   `electron --mode=launchDaemon` 缺少入口路径 → 子进程打印用法并退出 →
 *   握手永不完成 → launchDaemon 挂起 → 主窗口永不创建。
 *
 * 因此优先使用 electron-builder --dir 的打包产物运行 E2E。
 * 可用 `pnpm --filter geekgeekrun-ui build:unpack` 生成。
 */
function resolveLaunchTarget(): LaunchTarget {
  const override = process.env.GGR_E2E_APP_PATH
  if (override) {
    if (!fs.existsSync(override)) {
      throw new Error(`[e2e] GGR_E2E_APP_PATH 指向的文件不存在：${override}`)
    }
    return { executablePath: override, baseArgs: [], mode: 'packaged' }
  }

  const packaged = packagedExeCandidates.find((p) => fs.existsSync(p))
  if (packaged) {
    return { executablePath: packaged, baseArgs: [], mode: 'packaged' }
  }

  // 回退：裸 electron + 构建产物。注意：受上述守护进程自拉起限制，主窗口可能无法出现。
  const missing = [mainEntry, rendererEntry].filter((p) => !fs.existsSync(p))
  if (missing.length) {
    throw new Error(
      `[e2e] 未找到打包产物，且缺少 electron-vite 构建产物：\n  ${missing.join('\n  ')}\n` +
        `请先运行：pnpm --filter geekgeekrun-ui build:unpack（推荐）` +
        ` 或 pnpm --filter geekgeekrun-ui build`
    )
  }
  return { executablePath: electronExecutable, baseArgs: [mainEntry], mode: 'unpackaged' }
}

/**
 * 创建隔离的临时 HOME 目录，并预置首启同意标志文件，避免应用因“首次启动必读”
 * 未批准而 app.exit(0)。标志路径见
 * packages/ui/src/main/features/first-launch-notice-window.ts：
 *   <home>/.geekgeekrun/storage/ui-first-launch-notice-flag
 */
export function createIsolatedHome(): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-e2e-home-'))
  const storageDir = path.join(home, '.geekgeekrun', 'storage')
  fs.mkdirSync(storageDir, { recursive: true })
  fs.writeFileSync(path.join(storageDir, 'ui-first-launch-notice-flag'), 'e2e')
  // Windows 上一并隔离 AppData，避免污染真实用户目录
  fs.mkdirSync(path.join(home, 'AppData', 'Roaming'), { recursive: true })
  fs.mkdirSync(path.join(home, 'AppData', 'Local'), { recursive: true })
  return home
}

export async function launchApp(home: string): Promise<ElectronApplication> {
  const target = resolveLaunchTarget()
  const userDataDir = path.join(home, 'electron-user-data')
  fs.mkdirSync(userDataDir, { recursive: true })

  return electron.launch({
    executablePath: target.executablePath,
    // --user-data-dir 隔离 Electron userData（含单实例锁），避免与真实/并发实例冲突
    args: [...target.baseArgs, `--user-data-dir=${userDataDir}`],
    cwd: uiPackageDir,
    timeout: 45_000,
    env: {
      ...process.env,
      // 运行时目录隔离：首启标志与 ~/.geekgeekrun 配置均基于 os.homedir()
      USERPROFILE: home,
      HOME: home,
      APPDATA: path.join(home, 'AppData', 'Roaming'),
      LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
      GEEKGEEKRUN_ENABLE_LOG_TO_FILE: ''
    }
  })
}

function killProcessTree(pid?: number): void {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      // /T 连同子进程一起结束（含 renderer/gpu/utility 及守护进程），/F 强制
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      process.kill(pid, 'SIGKILL')
    }
  } catch {
    // ignore
  }
}

async function closeApp(app: ElectronApplication): Promise<void> {
  const proc = app.process()
  const pid = proc?.pid
  // 先在主进程仍存活时结束整棵进程树：此时 detached 守护进程仍是主进程的子进程，
  // taskkill /T 可一并回收；否则 app.close() 会让主进程先退出、守护进程被孤儿化，
  // 之后再按已失效的 pid kill 就抓不到，残留进程会拖垮 worker teardown。
  killProcessTree(pid)
  await Promise.race([
    app.close().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, 5_000))
  ])
}

type Fixtures = {
  /** 隔离的临时 HOME 目录（自动创建 + 清理） */
  home: string
  /** 已启动的 Electron 应用实例（自动关闭） */
  electronApp: ElectronApplication
  /** 主窗口（firstWindow），已等待 DOM 加载 */
  mainWindow: Page
}

export const test = base.extend<Fixtures>({
  home: async ({}, use) => {
    const home = createIsolatedHome()
    await use(home)
    try {
      fs.rmSync(home, { recursive: true, force: true })
    } catch {
      // Windows 上后台守护进程/sqlite 可能短暂占用文件，清理失败可忽略
    }
  },
  electronApp: async ({ home }, use) => {
    const app = await launchApp(home)
    await use(app)
    await closeApp(app)
  },
  mainWindow: async ({ electronApp }, use) => {
    const win = await electronApp.firstWindow()
    await win.waitForLoadState('domcontentloaded')
    await use(win)
  }
})

export { expect } from '@playwright/test'
