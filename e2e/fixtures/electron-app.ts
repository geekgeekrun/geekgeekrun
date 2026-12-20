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
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord
} from './browser-runtime'
import { getE2eAnalyticsEnv } from './analytics-events'

const currentDir = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(currentDir, '..', '..')
const uiPackageDir = path.join(repoRoot, 'packages', 'ui')

// electron-vite 构建产物入口（见 packages/ui/package.json "main"）
const mainEntry = path.join(uiPackageDir, 'out', 'main', 'index.js')
const rendererEntry = path.join(uiPackageDir, 'out', 'renderer', 'index.html')

const distDir = path.join(uiPackageDir, 'dist')

/**
 * 当前平台下，打包产物目录内可执行文件的相对路径。
 * 见 electron-builder.yml：win.executableName=geekgeekrun。
 */
function executableRelativePaths(): string[] {
  if (process.platform === 'win32') {
    return ['geekgeekrun.exe']
  }
  if (process.platform === 'darwin') {
    return [path.join('GeekGeekRun.app', 'Contents', 'MacOS', 'GeekGeekRun')]
  }
  // Linux 未在 electron-builder.yml 里指定 executableName，electron-builder 会
  // 按 package.json 的 name 生成 `geekgeekrun-ui`；Windows 显式指定为 `geekgeekrun`。
  return ['geekgeekrun', 'geekgeekrun-ui']
}

/**
 * 扫描 `packages/ui/dist/` 找出当前平台的打包可执行文件。
 *
 * **不硬编码目录名**：electron-builder 的输出目录随 target 与 arch 变化
 * （`mac` / `mac-arm64` / `mac-universal`、`win-unpacked` / `win-arm64-unpacked`、
 * `linux-unpacked` / `linux-arm64-unpacked` ……）。曾经写死三条的版本在 Apple
 * Silicon 上必然落空（产物是 `dist/mac-arm64/`），落空后静默退化成裸 electron，
 * 于是每个用例卡满 60s 超时——而报错信息里没有一个字提到真正的原因。
 *
 * 现在候选列表由文件系统给出：列出 dist 下的子目录，逐个探测可执行文件是否存在。
 * 机器上同时存在多份产物时，优先与当前 `process.arch` 匹配的那一份。
 */
function findPackagedExecutable(): string | null {
  let entries: string[]
  try {
    entries = fs
      .readdirSync(distDir, { withFileTypes: true })
      .filter((it) => it.isDirectory())
      .map((it) => it.name)
  } catch {
    return null // dist 还不存在
  }

  const archFirst = [...entries].sort((a, b) => {
    const score = (name: string) => (name.includes(process.arch) ? 0 : 1)
    return score(a) - score(b)
  })

  for (const dirName of archFirst) {
    for (const relative of executableRelativePaths()) {
      const candidate = path.join(distDir, dirName, relative)
      if (fs.existsSync(candidate)) {
        return candidate
      }
    }
  }
  return null
}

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

  const packaged = findPackagedExecutable()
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

  // 退化必须够吵：静默退化的表现是 43 个用例逐个 60s 超时后全红，而报错信息
  // 完全指向错误的方向（看起来像应用坏了），排查成本远高于直接说明原因。
  console.warn(
    [
      '',
      '='.repeat(78),
      '[e2e] ⚠️  未找到打包产物，已退化为「裸 electron + 构建产物」模式。',
      '',
      '     该模式下守护进程无法自拉起（argv[0] 是裸 electron 而非应用可执行文件），',
      '     主窗口很可能永不创建 —— 依赖窗口的用例会逐个卡满 60s 超时后失败。',
      '',
      '     补救（二选一）：',
      '       1) pnpm --filter geekgeekrun-ui build:unpack   # 推荐',
      '       2) GGR_E2E_APP_PATH=<打包可执行文件绝对路径> pnpm test:e2e',
      '',
      `     已扫描目录：${distDir}`,
      '='.repeat(78),
      ''
    ].join('\n')
  )
  return { executablePath: electronExecutable, baseArgs: [mainEntry], mode: 'unpackaged' }
}

/**
 * 创建隔离的临时运行时目录，并预置首启同意标志与 OOBE 完成标志，避免应用因
 * “首次启动必读”未批准而 app.exit(0)，也避免大部分用例被首启配置向导挡住。
 * 标志路径见：
 *   packages/ui/src/main/features/first-launch-flag.ts
 *   packages/ui/src/main/features/oobe/state.ts
 *     <GEEKGEEKRUN_HOME>/storage/ui-first-launch-notice-flag
 *     <GEEKGEEKRUN_HOME>/storage/ui-oobe-complete-flag
 */
export function createIsolatedRuntimeDir(): string {
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-e2e-runtime-'))
  const storageDir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(storageDir, { recursive: true })
  fs.writeFileSync(path.join(storageDir, 'ui-first-launch-notice-flag'), 'e2e')
  // 默认视为「已完成配置向导」的用户：绝大多数用例关心的是主面板/配置页，
  // 不应被 OOBE 首启路由挡住；OOBE 专用用例会显式删除该标志。
  fs.writeFileSync(path.join(storageDir, 'ui-oobe-complete-flag'), 'e2e')
  // 预建 config/：配置读取与升级迁移都假定它存在，缺失会在模块加载期 ENOENT。
  fs.mkdirSync(path.join(runtimeDir, 'config'), { recursive: true })
  return runtimeDir
}

/**
 * 在应用的所有窗口里，按内容谓词找到目标窗口（首启协议、简历编辑器、
 * cookie 助手等都是独立 BrowserWindow）。找到后等待其 DOM 加载完成再返回。
 */
export async function findWindow(
  app: ElectronApplication,
  predicate: (w: Page) => Promise<boolean>,
  { timeout = 30_000, message = '等待目标窗口出现' }: { timeout?: number; message?: string } = {}
): Promise<Page> {
  let found: Page | undefined
  const { expect } = await import('@playwright/test')
  await expect
    .poll(
      async () => {
        for (const w of app.windows()) {
          try {
            if (await predicate(w)) {
              found = w
              return true
            }
          } catch {
            // 窗口可能正在导航
          }
        }
        return false
      },
      { timeout, intervals: [400], message }
    )
    .toBe(true)
  await found!.waitForLoadState('domcontentloaded')
  return found!
}

/**
 * 记住每个应用实例对应的隔离运行时目录，供 closeApp 兜底清扫残留进程时使用。
 * 用 WeakMap：实例被回收后自动移除，不会拖住引用。
 */
const runtimeDirByApp = new WeakMap<ElectronApplication, string>()

export async function launchApp(
  runtimeDir: string,
  extraEnv: Record<string, string> = {}
): Promise<ElectronApplication> {
  const target = resolveLaunchTarget()
  const userDataDir = path.join(runtimeDir, 'electron-user-data')
  fs.mkdirSync(userDataDir, { recursive: true })

  const app = await electron.launch({
    executablePath: target.executablePath,
    // --user-data-dir 隔离 Electron userData（含单实例锁），避免与真实/并发实例冲突
    args: [...target.baseArgs, `--user-data-dir=${userDataDir}`],
    cwd: uiPackageDir,
    timeout: 45_000,
    env: {
      ...process.env,
      // 运行时目录隔离：直接指定应用运行时根目录，无需劫持 HOME/USERPROFILE。
      // 该变量在主进程入口被归一化为绝对路径并写回 env，故守护/worker/登录子进程继承同一目录。
      GEEKGEEKRUN_HOME: runtimeDir,
      GEEKGEEKRUN_ENABLE_LOG_TO_FILE: '',
      // E2E 埋点输出：所有进程（UI/daemon/worker）继承同一输出路径
      ...getE2eAnalyticsEnv(),
      // 允许调用方注入额外 env（如 CHROMIUM_EXECUTABLE_PATH 驱动应用自身的浏览器自动检测）
      ...extraEnv
    }
  })
  runtimeDirByApp.set(app, runtimeDir)
  return app
}

/**
 * P5 独立助手模式直接启动（不走主窗口 + daemon 链路）。
 *
 * 用法：
 *   launchStandaloneMode(runtimeDir, 'cookieAssistant')
 *   launchStandaloneMode(runtimeDir, 'browserAssistant', { autoFind: true })
 *   launchStandaloneMode(runtimeDir, 'messageBox', { type: 'error', message: '出错了' })
 *
 * 返回 Playwright ElectronApplication，调用方通过 app.windows() / app.firstWindow()
 * 获取窗口；关闭后进程自行退出（standalone 模式）。
 *
 * 注意：单实例锁（user-data-dir）默认与主应用隔离；需要测试「同 mode 再启动」
 *       时可通过 sharedUserDataDir 参数共用同一锁目录。
 */
export async function launchStandaloneMode(
  runtimeDir: string,
  mode:
    | 'messageBox'
    | 'browserAssistant'
    | 'cookieAssistant'
    | 'llmConfig'
    | 'resumeEditor'
    | 'readNoReplyReminderLlmMock',
  params?: Record<string, unknown>,
  { sharedUserDataDir }: { sharedUserDataDir?: string } = {}
): Promise<ElectronApplication> {
  const target = resolveLaunchTarget()
  const userDataDir = sharedUserDataDir ?? path.join(runtimeDir, 'electron-user-data')
  fs.mkdirSync(userDataDir, { recursive: true })

  const extraArgs: string[] = [`--user-data-dir=${userDataDir}`, `--mode=${mode}`]

  // messageBox / browserAssistant 支持 param-file 参数
  if (params && mode !== 'cookieAssistant' && mode !== 'llmConfig' && mode !== 'resumeEditor' && mode !== 'readNoReplyReminderLlmMock') {
    const paramFile = path.join(runtimeDir, `${mode}-params.json`)
    fs.writeFileSync(paramFile, JSON.stringify(params))
    extraArgs.push(`--param-file=${paramFile}`)
  }

  const app = await electron.launch({
    executablePath: target.executablePath,
    args: [...target.baseArgs, ...extraArgs],
    cwd: uiPackageDir,
    timeout: 45_000,
    env: {
      ...process.env,
      GEEKGEEKRUN_HOME: runtimeDir,
      GEEKGEEKRUN_ENABLE_LOG_TO_FILE: '',
      ...getE2eAnalyticsEnv()
    }
  })
  runtimeDirByApp.set(app, runtimeDir)
  return app
}

/** 自顶向下收集某进程的全部后代 pid（POSIX：靠 pgrep -P 逐层展开）。 */
function collectDescendantPids(pid: number): number[] {
  const descendants: number[] = []
  const pending = [pid]
  while (pending.length) {
    const current = pending.pop()!
    const result = spawnSync('pgrep', ['-P', String(current)], { encoding: 'utf8' })
    const children = (result.stdout ?? '')
      .split('\n')
      .map((line) => Number(line.trim()))
      .filter((childPid) => Number.isInteger(childPid) && childPid > 0)
    descendants.push(...children)
    pending.push(...children)
  }
  return descendants
}

function killProcessTree(pid?: number): void {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      // /T 连同子进程一起结束（含 renderer/gpu/utility 及守护进程），/F 强制
      spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } else {
      // POSIX 没有 taskkill /T：只 kill 主进程的话，detached 起的守护进程会被 init
      // 收养成孤儿（实测跑一轮 43 条用例漏 73 个 daemon、连带 200+ 个 helper 进程）。
      // 也不能按进程组 kill——守护进程 detached 后自成一组，收不到信号。
      // 故先把后代全枚举出来，**自底向上**逐个 SIGKILL，最后才杀主进程：
      // 反过来先杀主进程会让后代提前被收养，pgrep -P 就再也串不起这棵树。
      for (const descendantPid of collectDescendantPids(pid).reverse()) {
        try {
          process.kill(descendantPid, 'SIGKILL')
        } catch {
          // 可能已自行退出
        }
      }
      process.kill(pid, 'SIGKILL')
    }
  } catch {
    // ignore
  }
}

/**
 * 兜底清扫：按隔离运行时目录（GEEKGEEKRUN_HOME）杀掉遗留进程。
 *
 * 为什么需要：用例自身触发退出时（首启协议页点「退出程序」），主进程先于 closeApp 结束，
 * detached 守护进程当场被 init 收养——此时既没有 pid 可用，也无法再靠 pgrep -P 串起进程树。
 * 好在每个用例的 GEEKGEEKRUN_HOME 都是唯一的临时目录（ggr-e2e-runtime-*），可据此精确定位，
 * 不会误伤用户自己开着的应用实例（那用的是 ~/.geekgeekrun）。
 *
 * 传入前缀 `ggr-e2e-runtime-` 即可清扫本轮所有用例的残留（供全局收尾用）。
 * Windows 由 taskkill /T 覆盖，无需此路径。
 */
/**
 * 从 daemon 单例锁文件里读 pid（若存在且格式合法）。
 * 供 Windows/macOS 统一定位守护进程：命令行不带 GEEKGEEKRUN_HOME，但锁文件永远在 runtimeDir。
 */
function readDaemonLockPid(runtimeDir: string): number | null {
  try {
    const lockPath = path.join(runtimeDir, 'run', 'daemon.lock')
    if (!fs.existsSync(lockPath)) return null
    const raw = fs.readFileSync(lockPath, 'utf-8')
    const obj = JSON.parse(raw) as { pid?: unknown }
    return typeof obj.pid === 'number' && obj.pid > 0 ? obj.pid : null
  } catch {
    return null
  }
}

/**
 * Windows 下枚举所有进程（pid + ppid + command line）。
 * 用 Get-CimInstance 而不是 wmic（后者已 deprecated 且输出不可靠）。
 */
interface WinProc {
  pid: number
  ppid: number
  commandLine: string
}
function listWindowsProcesses(): WinProc[] {
  if (process.platform !== 'win32') return []
  try {
    const ps = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Csv -NoTypeInformation'
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    )
    if (ps.status !== 0) return []
    const lines = (ps.stdout ?? '').split(/\r?\n/).filter(Boolean)
    if (lines.length < 2) return []
    // CSV header 固定："ProcessId","ParentProcessId","CommandLine"
    const out: WinProc[] = []
    for (let i = 1; i < lines.length; i++) {
      // 手动解析简单 CSV（字段可能被双引号包裹；command line 可能含逗号）
      // 仅三列且前两列一定是数字，所以能稳妥 split
      const m = lines[i].match(/^"?(\d+)"?,"?(\d+)"?,"?(.*)"?$/)
      if (!m) continue
      const pid = Number(m[1])
      const ppid = Number(m[2])
      const commandLine = (m[3] ?? '').replace(/"",""/g, '","') // 简单还原转义残留
      if (!Number.isInteger(pid) || pid <= 0) continue
      out.push({ pid, ppid: Number.isInteger(ppid) && ppid > 0 ? ppid : 0, commandLine })
    }
    return out
  } catch {
    return []
  }
}

/**
 * 读取指定进程的命令行（跨平台；读不到返回 null）。
 *
 * 用来断言守护进程的启动方式：Node 模式下命令行是「应用 exe + 守护进程入口脚本」，
 * 旧 Electron 模式下带 `--mode=launchDaemon`。Windows 复用上面的 CIM 枚举；
 * Linux 读 `/proc/<pid>/cmdline`；macOS 走 `ps`。
 */
export function readProcessCommandLine(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null
  if (process.platform === 'win32') {
    return listWindowsProcesses().find((p) => p.pid === pid)?.commandLine ?? null
  }
  try {
    return fs
      .readFileSync(`/proc/${pid}/cmdline`, 'utf8')
      .replace(/\0/g, ' ')
      .trim()
  } catch {
    try {
      const result = spawnSync('ps', ['-p', String(pid), '-o', 'command='], {
        encoding: 'utf8'
      })
      return result.status === 0 ? (result.stdout ?? '').trim() : null
    } catch {
      return null
    }
  }
}

/**
 * 跨平台：拿到「挂在这个 runtimeDir 上的所有 pid」。
 * 命中条件（任一）：
 *   1) 进程 command line 包含 runtimeDir 路径
 *   2) 进程 pid 等于 daemon.lock 里的 pid（守护进程本身——它通常是 detached 的，
 *      命令行未必带 GEEKGEEKRUN_HOME，但其单例锁写在 runtimeDir/run/ 下）
 *   3) macOS/Linux 作为兜底：ps -E 的整行包含 runtimeDir（环境变量里带 GEEKGEEKRUN_HOME）
 */
function collectRuntimePids(runtimeDir: string): Set<number> {
  const pids = new Set<number>()
  if (!runtimeDir) return pids

  const daemonPid = readDaemonLockPid(runtimeDir)

  if (process.platform === 'win32') {
    const norm = runtimeDir.toLowerCase()
    for (const p of listWindowsProcesses()) {
      if (p.pid === process.pid) continue
      const cmd = p.commandLine.toLowerCase()
      if (cmd.includes(norm)) {
        pids.add(p.pid)
      } else if (daemonPid && p.pid === daemonPid) {
        pids.add(p.pid)
      }
    }
    return pids
  }

  if (process.platform === 'linux') {
    // Linux procps 的 ps 不支持 BSD/macOS 的 -E（会报「不支持的 SysV 选项」），
    // 直接读 /proc 的命令行与环境变量（同一用户可读）。
    let entries: string[] = []
    try {
      entries = fs.readdirSync('/proc')
    } catch {
      /* ignore */
    }
    for (const entry of entries) {
      if (!/^\d+$/.test(entry)) continue
      const pid = Number(entry)
      if (pid === process.pid) continue
      let matched = false
      try {
        if (fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(runtimeDir)) {
          matched = true
        }
      } catch {
        /* 进程可能已退出或无权限 */
      }
      if (!matched) {
        try {
          if (
            fs
              .readFileSync(`/proc/${pid}/environ`, 'utf8')
              .includes(`GEEKGEEKRUN_HOME=${runtimeDir}`)
          ) {
            matched = true
          }
        } catch {
          /* 进程可能已退出或无权限 */
        }
      }
      if (matched) pids.add(pid)
    }
  } else {
    // macOS：ps -E，环境变量附在命令行之后，包含 GEEKGEEKRUN_HOME
    try {
      const result = spawnSync('ps', ['-E', '-A', '-o', 'pid=,command='], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024
      })
      const lines = (result.stdout ?? '').split('\n')
      for (const line of lines) {
        if (!line.includes(runtimeDir)) continue
        const pid = Number(line.trim().split(/\s+/)[0])
        if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue
        pids.add(pid)
      }
    } catch {
      /* ignore */
    }
  }
  // 守护进程 pid 可能刚 fork 完，命令行/环境变量 ps 还没刷新——按锁文件补一次
  if (daemonPid && daemonPid !== process.pid) {
    // 验证存活：0 信号在 Node 对所有平台都不会真正发信号，仅检查进程表
    try {
      process.kill(daemonPid, 0)
      pids.add(daemonPid)
    } catch {
      /* 已退出 */
    }
  }
  return pids
}

/**
 * 数一数还有几个进程挂在这个隔离运行时目录上（只数不杀）。
 *
 * 这是 P2 「进程树清理」的**可观测性**所在：`closeApp` 与 `globalTeardown` 都会
 * 兜底清扫，兜底一开，清理失效也照样绿。要证明清理真的生效，就得在任何清扫
 * 之前数一次。
 */
export function countProcessesByRuntimeDir(runtimeDir: string): number {
  return collectRuntimePids(runtimeDir).size
}

export function killProcessesByRuntimeDir(runtimeDir: string): void {
  const pids = [...collectRuntimePids(runtimeDir)]
  if (!pids.length) return

  if (process.platform === 'win32') {
    // taskkill /T /F 能树杀整棵后代（含 renderer/gpu/utility/守护进程子进程）。
    // 逐个 pid 调，避免超长 pid 列表超参数长度。
    for (const pid of pids) {
      try {
        spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        /* ignore */
      }
    }
    return
  }

  for (const pid of pids) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {
      // 可能已自行退出
    }
  }
}

export async function closeApp(app: ElectronApplication): Promise<void> {
  // 用例自身触发退出（如首启协议页点「退出程序」）时应用可能已经走完退出流程，
  // 此时 app.process() 会在已断开的实例上抛 TypeError（读 '_object'）——那属于
  // 「已经关掉了」，不是失败，吞掉即可，后续 kill/close 也都是幂等的兜底。
  let proc: ReturnType<ElectronApplication['process']> | undefined
  try {
    proc = app.process()
  } catch {
    proc = undefined
  }
  const pid = proc?.pid
  // 先在主进程仍存活时结束整棵进程树：此时 detached 守护进程仍是主进程的子进程，
  // taskkill /T 可一并回收；否则 app.close() 会让主进程先退出、守护进程被孤儿化，
  // 之后再按已失效的 pid kill 就抓不到，残留进程会拖垮 worker teardown。
  killProcessTree(pid)
  await Promise.race([
    app.close().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, 5_000))
  ])
  // 最后按隔离运行时目录再扫一遍。放在 closeApp 里（而非仅 fixture teardown）是因为
  // 多数用例是自己 createIsolatedRuntimeDir + launchApp + closeApp、并不走 electronApp fixture。
  // 扫两次：守护进程是 detached spawn 的，出现在进程表里有延迟，只扫一次会扑空。
  const runtimeDir = runtimeDirByApp.get(app)
  if (runtimeDir) {
    killProcessesByRuntimeDir(runtimeDir)
    await new Promise<void>((resolve) => setTimeout(resolve, 500))
    killProcessesByRuntimeDir(runtimeDir)
  }
}

// #region daemon 集成辅助（6.4 / 6.5 用）

/** daemon 锁文件解析后的 endpoint 信息 */
export interface DaemonEndpoint {
  endpoint: string
  token: string
  pid: number
  version: string
}

/** 从 runtimeDir 读 daemon.lock JSON。没启动或损坏返回 null。 */
export function readDaemonLock(runtimeDir: string): DaemonEndpoint | null {
  const lockPath = path.join(runtimeDir, 'run', 'daemon.lock')
  try {
    const raw = fs.readFileSync(lockPath, 'utf-8')
    const lock = JSON.parse(raw) as {
      port: number
      token: string
      pid: number
      version: string
    }
    if (!lock.port || lock.port <= 0 || !lock.token || typeof lock.token !== 'string') return null
    return {
      endpoint: `http://127.0.0.1:${lock.port}`,
      token: lock.token,
      pid: lock.pid,
      version: lock.version
    }
  } catch {
    return null
  }
}

/** 轮询直到 daemon.lock 出现且格式合法。默认 30s 超时。 */
export async function waitForDaemonReady(
  runtimeDir: string,
  timeoutMs = 30_000
): Promise<DaemonEndpoint> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const ep = readDaemonLock(runtimeDir)
    if (ep) return ep
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(`waitForDaemonReady: ${timeoutMs}ms 内 daemon.lock 未出现`)
}

/**
 * 通过 daemon POST /api/ui-requests 拉起独立 UI 进程。
 *
 * 返回 Promise<{ exitCode, signal }> —— daemon spawn 的 UI 子进程退出后才 resolve。
 * HTTP 层超时可选（daemon 默认不设超时，靠双向孤儿处置收敛）。
 */
export async function spawnUiViaDaemon(
  ep: DaemonEndpoint,
  mode: string,
  params?: Record<string, unknown>,
  httpTimeoutMs?: number
): Promise<{ exitCode: number | null; signal: string | null }> {
  const controller = new AbortController()
  let timer: NodeJS.Timeout | undefined
  if (httpTimeoutMs) {
    timer = setTimeout(() => controller.abort(), httpTimeoutMs)
  }

  try {
    const resp = await fetch(`${ep.endpoint}/api/ui-requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ep.token}`
      },
      body: JSON.stringify({ mode, params: params ?? {} }),
      signal: controller.signal
    })

    if (!resp.ok) {
      const text = await resp.text().catch(() => '')
      throw new Error(`spawnUiViaDaemon: HTTP ${resp.status}: ${text}`)
    }

    const body = (await resp.json()) as {
      ok: true
      exitCode: number | null
      signal: string | null
    }
    return { exitCode: body.exitCode, signal: body.signal }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 找 daemon spawn 的 UI 子进程 pid。
 *
 * @param parentPid daemon 进程 pid（UI 子进程的父进程）
 * @param mode 要匹配的 --mode 值（如 'messageBox'）
 *
 * 为什么不看 runtimeDir：daemon spawn UI 时 params 文件在系统 tmpdir，
 * 命令行里不一定有 runtimeDir 路径。直接按 parentPid + --mode 匹配最准。
 */
export function findUiProcessByMode(parentPid: number, mode: string): number[] {
  if (process.platform !== 'win32') return []
  const result: number[] = []
  // 命令行先小写化再比，needle 也必须小写——mode 都是 camelCase（messageBox /
  // cookieAssistant），直接用原样 needle 永远匹配不上。
  const needle = `--mode=${mode}`.toLowerCase()
  for (const p of listWindowsProcesses()) {
    if (p.ppid !== parentPid) continue
    if (p.commandLine.toLowerCase().includes(needle)) {
      result.push(p.pid)
    }
  }
  return result
}

// #endregion

type Fixtures = {
  /** 隔离的临时运行时目录（经 GEEKGEEKRUN_HOME 指定，自动创建 + 清理） */
  runtimeDir: string
  /** 已启动的 Electron 应用实例（自动关闭） */
  electronApp: ElectronApplication
  /** 主窗口（firstWindow），已等待 DOM 加载 */
  mainWindow: Page
}

export const test = base.extend<Fixtures>({
  runtimeDir: async ({}, use) => {
    const runtimeDir = createIsolatedRuntimeDir()
    // 有 Playwright Chromium 时种子化 last-used-browser-record：
    // 让主窗口的 pre-enter 阶段不因「本机没装 Chrome」而弹浏览器助手，
    // 否则所有走 fixture 的用例在无系统浏览器的机器上都会卡在启动页。
    const chromiumPath = resolveTestChromiumPath()
    if (chromiumPath) {
      seedLastUsedBrowserRecord(runtimeDir, chromiumPath)
    }
    await use(runtimeDir)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // Windows 上后台守护进程/sqlite 可能短暂占用文件，清理失败可忽略
    }
  },
  electronApp: async ({ runtimeDir }, use) => {
    const app = await launchApp(runtimeDir)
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
