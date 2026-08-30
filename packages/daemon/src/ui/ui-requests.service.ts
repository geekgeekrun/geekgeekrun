import { Injectable, Logger } from '@nestjs/common'
import { spawn, type ChildProcess } from 'node:child_process'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

/**
 * 一个挂起中的界面请求。
 *
 * UI 进程被 daemon spawn 出来后，HTTP 请求挂起直到该进程退出。owner 可选，用于
 * P2 归属清理——owner 消失时 daemon 应连带结束其派生的界面进程。
 */
export interface PendingUiRequest {
  id: string
  mode: string
  ownerTaskId?: string
  child: ChildProcess
  paramFilePath: string
  resolve: (result: UiRequestResult) => void
  reject: (err: Error) => void
  /** HTTP 请求是否仍在等待——为 false 时说明请求方已断开，我们该杀子进程 */
  alive: boolean
}

export interface UiRequestResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
}

export interface SpawnUiOptions {
  /** 界面模式名，对应 Electron 主进程的 --mode 分支 */
  mode: string
  /** 要传给界面进程的参数对象（会 JSON.stringify 到临时文件） */
  params?: Record<string, unknown>
  /** owner taskId（P2 归属） */
  ownerTaskId?: string
}

/**
 * 判断当前进程是不是跑在 Electron 里。
 *
 * daemon 有两种启动方式：Electron UI 链路（`spawn(electron, [..., --mode=launchDaemon])`）
 * 和纯 CLI 链路（`node daemon-main.mjs`）。只有 Electron 链路能再 spawn UI 子进程。
 */
function isRunningInElectron(): boolean {
  return !!process.versions.electron
}

/**
 * 计算 spawn Electron 子进程时传给 argv[0] 之后的入口参数。
 *
 * 对齐 relaunch-args.ts 的逻辑：
 * - 开发模式：`app.getAppPath()` 给出绝对入口路径
 * - 打包模式：不需要入口路径（argv[0] 就是 exe）
 *
 * 但 daemon 包里不能 `import { app } from 'electron'`（会在纯 Node 环境崩）。
 * 改用环境变量：launch-daemon.ts 在 spawn daemon 时已经把 getAppPath() 写进了
 * GEEKGEEKRUN_APP_PATH（如果没写就 fallback 到空数组）。
 */
function getElectronEntryArgs(): string[] {
  const appPath = process.env.GEEKGEEKRUN_APP_PATH
  if (appPath) {
    return [appPath]
  }
  // 打包模式：argv[0] 就是 exe，不用 entry path
  return []
}

@Injectable()
export class UiRequestsService {
  private readonly logger = new Logger(UiRequestsService.name)
  private readonly pending = new Map<string, PendingUiRequest>()

  /**
   * 可替换的 spawn 函数引用——默认指向 node:child_process.spawn。
   * 单测可以 override 这个属性来注入 fake，避免依赖 vi.mock 的 hoisting 时序问题。
   */
  protected spawnFn: typeof spawn = spawn

  /**
   * spawn 一个 Electron UI 子进程并挂起直到它退出。
   *
   * 设计要点：
   * - 参数经临时文件传递（避免命令行转义跨平台问题）
   * - 不设固定超时（双向孤儿处置收敛——请求方断开或子进程异常退出都能终止请求）
   * - 返回的 Promise 会在子进程 exit 时 resolve，或在请求被 abort 时 reject
   */
  async spawnUiAndWait(opts: SpawnUiOptions, signal?: AbortSignal): Promise<UiRequestResult> {
    if (!isRunningInElectron()) {
      throw new Error(
        '[ui-requests] 当前不在 Electron 进程内，无法 spawn UI 子进程（这是纯 CLI 链路）'
      )
    }

    const id = randomUUID()
    // 临时目录：运行时 tmpdir，用完即删
    const tmpDir = await mkdtemp(path.join(tmpdir(), 'geekgeekrun-ui-'))
    const paramFilePath = path.join(tmpDir, `params-${id}.json`)
    if (opts.params) {
      await writeFile(paramFilePath, JSON.stringify(opts.params), 'utf-8')
    }

    const args = [
      ...getElectronEntryArgs(),
      `--mode=${opts.mode}`,
      opts.params ? `--param-file=${paramFilePath}` : undefined
    ].filter((x): x is string => !!x)

    this.logger.debug(`[ui-requests] spawn ${opts.mode}: argv0=${process.argv[0]} args=${args.join(' ')}`)

    const child = this.spawnFn(process.argv[0], args, {
      env: { ...process.env },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false
    })

    const pending: PendingUiRequest = {
      id,
      mode: opts.mode,
      ownerTaskId: opts.ownerTaskId,
      child,
      paramFilePath,
      alive: true,
      resolve: () => {},
      reject: () => {}
    }
    this.pending.set(id, pending)

    // AbortSignal（来自 HTTP 请求断开）→ 杀子进程 + reject
    const onAbort = () => {
      if (!pending.alive) return
      pending.alive = false
      this.logger.debug(`[ui-requests] abort: kill child pid=${child.pid}`)
      try {
        child.kill('SIGTERM')
      } catch {
        // 进程可能已经退出
      }
      pending.reject(new Error('UI request aborted by client disconnect'))
      this.cleanup(id, tmpDir)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    return new Promise<UiRequestResult>((resolve, reject) => {
      pending.resolve = (result) => {
        signal?.removeEventListener('abort', onAbort)
        resolve(result)
      }
      pending.reject = (err) => {
        signal?.removeEventListener('abort', onAbort)
        reject(err)
      }

      child.once('error', (err) => {
        if (pending.alive) {
          pending.alive = false
          this.logger.error(`[ui-requests] child error: ${err.message}`)
          reject(err)
          this.cleanup(id, tmpDir)
        }
      })

      child.once('exit', (code, signalName) => {
        if (!pending.alive) return // abort 路径已处理
        pending.alive = false
        this.logger.debug(`[ui-requests] child exit pid=${child.pid} code=${code} signal=${signalName}`)
        resolve({ exitCode: code, signal: signalName })
        this.cleanup(id, tmpDir)
      })
    })
  }

  /**
   * 某个 task（owner）消失 → 连带 kill 它派生的所有 UI 进程。
   *
   * 被 P2 的归属清理调用——daemon 维护 task → owner 的映射，owner 没了就调这个。
   */
  killByOwner(ownerTaskId: string): void {
    for (const [id, req] of this.pending) {
      if (req.ownerTaskId === ownerTaskId && req.alive) {
        this.logger.debug(`[ui-requests] owner gone: kill ${id} (pid=${req.child.pid})`)
        try {
          req.child.kill('SIGTERM')
        } catch {
          // already dead
        }
        req.alive = false
        req.reject(new Error(`Owner task ${ownerTaskId} disappeared`))
        this.cleanup(id, path.dirname(req.paramFilePath))
      }
    }
  }

  /** 诊断与测试用：当前挂起中的请求数 */
  pendingCount(): number {
    return this.pending.size
  }

  private cleanup(id: string, tmpDir: string): void {
    this.pending.delete(id)
    // 异步清理临时目录——不阻塞 exit 事件
    void rm(tmpDir, { recursive: true, force: true }).catch(() => {
      // 清理失败不影响主流程
    })
  }
}

