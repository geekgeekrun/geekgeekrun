import { spawnSync } from 'node:child_process'
import minimist from 'minimist'

/**
 * Windows 安装器的预卸载命令（`geekgeekrun.exe --uninstall`）。
 *
 * NSIS 卸载器在删除程序文件前会启动本命令并限时等待它退出。该进程 MUST NOT 创建窗口、抢单实例锁
 * 或拉起守护进程：它只负责把所有同名进程停下来，然后退出。
 *
 * 顺序（与安装器规格一致）：
 *  1. `taskkill /IM geekgeekrun.exe`：不带 `/F`，向 GUI 进程发 WM_CLOSE，让主界面正常退出并断开
 *     守护连接；
 *  2. 等待 5 秒，给 UI、守护进程与独立助手模式完成收尾；
 *  3. `taskkill /F /IM geekgeekrun.exe`：强制结束所有残留同名进程。`--uninstall` 自身也是
 *     `geekgeekrun.exe` 且没有窗口，因此这一步会把它一起结束；如果它没有被结束，则主动 `exit(0)`。
 *
 * 映像名固定为打包产物名，而不是 `path.basename(process.execPath)`：开发模式下后者是
 * `electron.exe`，按它执行 taskkill 会误杀本机其它 Electron 进程。
 */

export const UNINSTALL_FLAG = 'uninstall'
export const UNINSTALL_GRACE_MS = 5_000
export const UNINSTALL_PROCESS_IMAGE = 'geekgeekrun.exe'

export interface TaskkillResult {
  status: number | null
  error?: Error
}

export interface UninstallPreProcessDeps {
  platform?: NodeJS.Platform
  imageName?: string
  pid?: number
  runTaskkill?: (args: string[]) => TaskkillResult
  delay?: (ms: number) => Promise<void>
  exit?: (code?: number) => void
  log?: (message: string) => void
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
  const pid = deps.pid ?? process.pid
  const delay = deps.delay ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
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

  log(`[uninstall] 优雅停止 ${imageName}`)
  // Exclude this process: it must stay alive for the 5 s grace period and is ended by the /F step.
  const graceful = run(['/IM', imageName, '/FI', `PID ne ${pid}`])
  if (graceful.error || graceful.status !== 0) {
    log(
      `[uninstall] 优雅停止未成功（${graceful.error?.message ?? graceful.status ?? 'unknown'}），5 秒后强制结束`
    )
  }

  await delay(UNINSTALL_GRACE_MS)

  log(`[uninstall] 强制结束 ${imageName}`)
  run(['/F', '/IM', imageName])

  // 正常路径上／F 已经把本进程杀掉；能走到这里说明它没有结束自身（权限不足等），安装器的兜底
  // taskkill 会再试一次。这里保持退出码 0，安装器不依赖具体退出码。
  exit(0)
}
