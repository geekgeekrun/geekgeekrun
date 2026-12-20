import { spawnSync } from 'node:child_process'
import path from 'node:path'
import minimist from 'minimist'

/**
 * Windows 安装器的预卸载命令（`geekgeekrun.exe --uninstall`）。
 *
 * NSIS 卸载器在删除程序文件前会启动本命令并限时等待它退出。该进程 MUST NOT 创建窗口、抢单实例锁
 * 或拉起守护进程：它只负责把**当前安装路径**下的进程停下来，然后退出。
 *
 * taskkill 本身不支持按完整路径过滤（只有 `/IM` 映像名与 `/FI` 的 PID/USERNAME 等过滤器），因此先用
 * WMI/CIM 枚举 `geekgeekrun.exe` 进程的 `ExecutablePath`，只挑选与 `process.execPath` 相同路径的 PID，
 * 再按 PID 逐个 `taskkill /PID`：
 *  1. `taskkill /PID <pid>`（不带 `/F`）：向 GUI 进程发 WM_CLOSE，让主界面正常退出并断开守护连接；
 *  2. 等待 5 秒，给 UI、守护进程与独立助手模式完成收尾；
 *  3. `taskkill /F /PID <pid>`：强制结束仍残留的、属于当前安装路径的进程。
 *
 * 映像名固定为打包产物名（默认 `geekgeekrun.exe`），但不再用 `/IM` 直接杀进程；不同目录下的同名
 * 程序（例如另一个安装副本或开发副本）不会被误杀。`--uninstall` 自身也排除在终止列表之外，结束后
 * 主动 `exit(0)`。
 */

export const UNINSTALL_FLAG = 'uninstall'
export const UNINSTALL_GRACE_MS = 5_000
export const UNINSTALL_PROCESS_IMAGE = 'geekgeekrun.exe'

export interface TaskkillResult {
  status: number | null
  error?: Error
}

export interface ProcessEntry {
  pid: number
  path?: string | null
}

export interface UninstallPreProcessDeps {
  platform?: NodeJS.Platform
  imageName?: string
  executablePath?: string
  pid?: number
  listProcesses?: () => ProcessEntry[]
  runTaskkill?: (args: string[]) => TaskkillResult
  delay?: (ms: number) => Promise<void>
  exit?: (code?: number) => void
  log?: (message: string) => void
}

/** Normalize a Windows executable path for case-insensitive comparison. */
export function normalizeExecutablePath(filePath: string): string {
  let normalized = filePath.trim().replace(/^"|"$/g, '')
  if (normalized.startsWith('\\\\?\\') || normalized.startsWith('\\??\\')) normalized = normalized.slice(4)
  return normalized.replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

/**
 * Lists `imageName` processes with their executable paths through PowerShell CIM. Executed with CreateProcess
 * (no shell), hidden, with a short timeout; failures return an empty list so NSIS can still run its own
 * path-scoped fallback.
 */
export function listProcessesByImage(imageName: string): ProcessEntry[] {
  const escaped = imageName.replace(/'/g, "''")
  const script = [
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8;',
    `Get-CimInstance Win32_Process -Filter "Name='${escaped}'" |`,
    '  ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; path = [string]$_.ExecutablePath } } |',
    '  ConvertTo-Json -Compress'
  ].join(' ')
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const powershell = path.join(
    process.env.SystemRoot ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe'
  )
  try {
    const result = spawnSync(
      powershell,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { encoding: 'utf8', windowsHide: true, timeout: 10000 }
    )
    if (result.error || result.status !== 0 || !result.stdout) return []
    const text = result.stdout.trim()
    if (!text) return []
    const parsed: unknown = JSON.parse(text)
    const rows = Array.isArray(parsed) ? parsed : [parsed]
    return rows
      .map((row): ProcessEntry | null => {
        const value = row as { pid?: unknown; path?: unknown }
        const pid = Number(value.pid)
        return Number.isInteger(pid) ? { pid, path: typeof value.path === 'string' ? value.path : null } : null
      })
      .filter((entry): entry is ProcessEntry => entry !== null)
  } catch {
    return []
  }
}

/**
 * 从入口 argv 里判断是否请求了 `--uninstall`。切前缀规则与 `main/index.ts` / `second-instance.ts`
 * 保持一致：开发模式多一个入口脚本路径。
 */
export function isUninstallRequested(
  argv: string[],
  isDev = process.env.NODE_ENV === 'development'
): boolean {
  const parsed = minimist(isDev ? argv.slice(2) : argv.slice(1))
  return parsed[UNINSTALL_FLAG] === true
}

export async function runUninstallPreProcess(deps: UninstallPreProcessDeps = {}): Promise<void> {
  const platform = deps.platform ?? process.platform
  const log = deps.log ?? ((message: string) => console.log(message))
  const exit = deps.exit ?? ((code = 0) => process.exit(code))

  if (platform !== 'win32') {
    log('[uninstall] 仅 Windows 安装器使用，忽略 --uninstall')
    exit(0)
    return
  }

  const imageName = deps.imageName ?? UNINSTALL_PROCESS_IMAGE
  const executablePath = deps.executablePath ?? process.execPath
  const targetPath = normalizeExecutablePath(executablePath)
  const pid = deps.pid ?? process.pid
  const delay = deps.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const listProcesses = deps.listProcesses ?? (() => listProcessesByImage(imageName))
  const rawRun =
    deps.runTaskkill ??
    ((args: string[]) => spawnSync('taskkill', args, { stdio: 'ignore', windowsHide: true }))

  // 注入的 runner 抛错也不能阻止后面的强制阶段；taskkill 的本地化输出不解析。
  const run = (args: string[]): TaskkillResult => {
    try {
      return rawRun(args)
    } catch (err) {
      return { status: null, error: err instanceof Error ? err : new Error(String(err)) }
    }
  }

  // taskkill has no executable-path filter: keep only PIDs from this install path and never this process.
  const matchingPids = (): number[] => {
    try {
      return listProcesses()
        .filter(
          (entry) =>
            Number.isInteger(entry.pid) &&
            entry.pid !== pid &&
            typeof entry.path === 'string' &&
            entry.path !== '' &&
            normalizeExecutablePath(entry.path) === targetPath
        )
        .map((entry) => entry.pid)
    } catch (err) {
      log(`[uninstall] 枚举进程失败（${err instanceof Error ? err.message : String(err)}）`)
      return []
    }
  }

  log(`[uninstall] 优雅停止 ${executablePath}`)
  for (const targetPid of matchingPids()) {
    const graceful = run(['/PID', String(targetPid)])
    if (graceful.error || graceful.status !== 0) {
      log(
        `[uninstall] 优雅停止 PID ${targetPid} 未成功（${graceful.error?.message ?? graceful.status ?? 'unknown'}）`
      )
    }
  }

  await delay(UNINSTALL_GRACE_MS)

  const remaining = matchingPids()
  log(`[uninstall] 强制结束 ${executablePath}（${remaining.length} 个进程）`)
  for (const targetPid of remaining) {
    run(['/F', '/PID', String(targetPid)])
  }

  // 本进程不在终止列表里；强制阶段后主动退出 0，安装器不依赖具体退出码。
  exit(0)
}
