import { Injectable, Logger } from '@nestjs/common'
import {
  UI_ENTRY_ARGS_ENV_KEY,
  parseUiEntryArgs
} from '@geekgeekrun/protocol/spawn-contract.mjs'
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
 *
 * 6.3 新增：同 mode 的后续请求不 spawn 新进程，而是加入已有请求的 `followers`
 * 数组——daemon 给已有进程发 focus 信号（通过 stdin 管道），所有 follower 跟着
 * 原请求一起 resolve。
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
  /** 6.3：同 mode 的后续请求挂在这里——进程不重复 spawn，只发 focus 信号 */
  followers: PendingUiRequest[]
}

export interface UiRequestResult {
  exitCode: number | null
  signal: NodeJS.Signals | null
  /**
   * 界面进程是被**超时**终止的，而不是自己结束的。
   *
   * 只有携带 `timeoutMs` 且由该请求派生了界面进程时才可能为 true；
   * 调用方据此把「没人操作」与「用户正常关闭」区分开。
   */
  timedOut?: boolean
}

export interface SpawnUiOptions {
  /** 界面模式名，对应 Electron 主进程的 --mode 分支 */
  mode: string
  /** 要传给界面进程的参数对象（会 JSON.stringify 到临时文件） */
  params?: Record<string, unknown>
  /** owner taskId（P2 归属） */
  ownerTaskId?: string
  /**
   * 可选等待上限（毫秒）。到点后守护进程终止**本次派生**的界面进程，
   * 并以 `{ timedOut: true }` 返回。
   *
   * 不传即保持既有语义：一直挂起到界面进程结束。设备无人值守时它才有意义——
   * 界面进程一直不结束是「界面进程先退出」与「请求方先断开」之外的第三条路径，
   * 没有这个上限就没有出口。
   *
   * **只对派生了界面进程的请求生效**：以 follower 身份加入已有进程的请求
   * 不单独计时（它没有自己的进程，杀别人的窗口语义不成立）。
   */
  timeoutMs?: number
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
 * 约定与解析都在协议包里（`spawn-contract.mjs`），两侧同取一份；
 * 为什么必须区分「打包模式的空」与「没人设置」，见那里的注释。
 */
function getElectronEntryArgs(): string[] {
  try {
    return parseUiEntryArgs(process.env[UI_ENTRY_ARGS_ENV_KEY])
  } catch (err) {
    throw new Error(`[ui-requests] ${(err as Error).message}`)
  }
}

/** 发给 UI 进程的 stdin 信号类型（6.3 跨进程 focus） */
type DaemonUiSignal = { type: 'focus' }

@Injectable()
export class UiRequestsService {
  private readonly logger = new Logger(UiRequestsService.name)
  private readonly pending = new Map<string, PendingUiRequest>()

  /**
   * 4.7：向主界面广播 UI 进程结果的回调。
   * 由 bootstrap 通过 setBroadcast() 注入 events-server.broadcast；
   * 在纯 CLI 链路（无事件通道）下可能为 undefined，此时静默跳过广播。
   */
  private broadcastCb?: (message: unknown) => void

  /** bootstrap 注入事件通道广播函数（4.7） */
  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcastCb = fn
  }

  /**
   * 4.7：向所有监听事件通道的客户端广播 UI 请求结果。
   * 消息类型：{ type: 'ui-request-result', mode, ownerTaskId?, exitCode, signal }
   */
  private broadcastResult(req: PendingUiRequest, result: UiRequestResult): void {
    if (!this.broadcastCb) return
    try {
      this.broadcastCb({
        type: 'ui-request-result',
        mode: req.mode,
        ownerTaskId: req.ownerTaskId,
        exitCode: result.exitCode,
        signal: result.signal
      })
    } catch (err) {
      this.logger.warn(`[ui-requests] broadcast failed: ${(err as Error).message}`)
    }
  }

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
   * - 默认不设固定超时（双向孤儿处置收敛——请求方断开或子进程异常退出都能终止请求）；
   *   调用方可用 `timeoutMs` 显式要求上限，见该字段的注释
   * - 返回的 Promise 会在子进程 exit 时 resolve，或在请求被 abort 时 reject
   * - 6.3：同 mode 已有活跃 UI 进程 → 发 focus 信号 + 当前请求挂为 follower，
   *   跟随原进程一起 resolve
   */
  async spawnUiAndWait(opts: SpawnUiOptions, signal?: AbortSignal): Promise<UiRequestResult> {
    if (!isRunningInElectron()) {
      throw new Error(
        '[ui-requests] 当前不在 Electron 进程内，无法 spawn UI 子进程（这是纯 CLI 链路）'
      )
    }

    // ─── 6.3：查重——同 mode 已有活跃进程就不重复 spawn ───
    const existing = this.findAliveByMode(opts.mode)
    if (existing) {
      return this.joinAsFollower(existing, opts, signal)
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

    // 6.3：stdio 从 ignore 改 pipe——stdin 用来给 UI 进程发 focus 信号
    const child = this.spawnFn(process.argv[0], args, {
      env: { ...process.env },
      stdio: ['pipe', 'pipe', 'pipe'],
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
      reject: () => {},
      followers: []
    }
    this.pending.set(id, pending)

    // AbortSignal（来自 HTTP 请求断开）→ 杀子进程 + reject + 所有 follower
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
      // followers 跟着一起 reject（它们的 abort 已经各自处理）
      for (const f of pending.followers) {
        f.alive = false
        f.reject(new Error('Leader UI request aborted'))
      }
      this.cleanup(id, tmpDir)
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    return new Promise<UiRequestResult>((resolve, reject) => {
      /** 超时定时器。任何一条结束路径都要清掉它，否则进程会被它多挂一段时间 */
      let timeoutTimer: NodeJS.Timeout | null = null
      const clearTimeoutTimer = () => {
        if (timeoutTimer) {
          clearTimeout(timeoutTimer)
          timeoutTimer = null
        }
      }

      pending.resolve = (result) => {
        clearTimeoutTimer()
        signal?.removeEventListener('abort', onAbort)
        // 所有 follower 跟着一起 resolve
        for (const f of pending.followers) {
          f.alive = false
          f.resolve(result)
        }
        resolve(result)
      }
      pending.reject = (err) => {
        clearTimeoutTimer()
        signal?.removeEventListener('abort', onAbort)
        // 所有 follower 跟着一起 reject
        for (const f of pending.followers) {
          f.alive = false
          f.reject(err)
        }
        reject(err)
      }

      child.once('error', (err) => {
        if (pending.alive) {
          pending.alive = false
          this.logger.error(`[ui-requests] child error: ${err.message}`)
          pending.reject(err) // 走 pending.reject → 连带 reject 所有 follower
          this.cleanup(id, tmpDir)
        }
      })

      child.once('exit', (code, signalName) => {
        if (!pending.alive) return // abort / 超时路径已处理
        pending.alive = false
        this.logger.debug(`[ui-requests] child exit pid=${child.pid} code=${code} signal=${signalName}`)
        const result = { exitCode: code, signal: signalName }
        // 4.7 广播给事件通道的所有监听者（主界面）
        this.broadcastResult(pending, result)
        pending.resolve(result) // 连带 resolve 所有 follower
        this.cleanup(id, tmpDir)
      })

      // 可选等待上限：到点终止**本次派生**的界面进程，并以 timedOut 结果返回。
      //
      // 与 exit 处理器共用 `pending.alive` 这个守卫——两者谁先到谁生效，
      // 后到的那个看到 alive=false 会直接返回，不会重复 resolve 或重复 cleanup。
      if (typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0) {
        timeoutTimer = setTimeout(() => {
          timeoutTimer = null
          if (!pending.alive) return
          pending.alive = false
          this.logger.warn(
            `[ui-requests] timeout ${opts.timeoutMs}ms: kill child pid=${child.pid} (mode=${opts.mode})`
          )
          try {
            child.kill('SIGTERM')
          } catch {
            // 进程可能已经退出
          }
          const result: UiRequestResult = { exitCode: null, signal: 'SIGTERM', timedOut: true }
          this.broadcastResult(pending, result)
          pending.resolve(result) // 连带 resolve 所有 follower
          this.cleanup(id, tmpDir)
        }, opts.timeoutMs)
        // 不让定时器单独撑住事件循环
        timeoutTimer.unref?.()
      }
    })
  }

  /**
   * 某个 task（owner）消失 → 连带 kill 它派生的所有 UI 进程。
   *
   * 被 P2 的归属清理调用——daemon 维护 task → owner 的映射，owner 没了就调这个。
   * 6.3：连带 kill 也会杀 follower 挂着的进程。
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
        // followers 跟着 reject
        for (const f of req.followers) {
          f.alive = false
          f.reject(new Error(`Owner task ${ownerTaskId} disappeared (follower)`))
        }
        this.cleanup(id, path.dirname(req.paramFilePath))
      }
    }
  }

  /** 诊断与测试用：当前挂起中的请求数（含 followers） */
  pendingCount(): number {
    let total = this.pending.size
    for (const req of this.pending.values()) {
      total += req.followers.length
    }
    return total
  }

  /** 6.3：诊断用——指定 mode 是否有活跃请求 */
  hasAliveByMode(mode: string): boolean {
    return !!this.findAliveByMode(mode)
  }

  /**
   * 6.3：通过 stdin 管道给 UI 进程发 focus 信号。
   * 进程侧监听 stdin data，收到 { type: 'focus' } 时 show+focus 窗口。
   */
  signalFocus(child: ChildProcess): void {
    const signal: DaemonUiSignal = { type: 'focus' }
    try {
      child.stdin?.write(JSON.stringify(signal) + '\n')
      this.logger.debug(`[ui-requests] sent focus signal via stdin to pid=${child.pid}`)
    } catch (err) {
      // stdin 可能已经关闭（进程刚退出）
      this.logger.warn(`[ui-requests] focus signal failed: ${(err as Error).message}`)
    }
  }

  // ─── 6.3 内部辅助 ───

  /** 从 pending 里找同 mode 且 alive 的请求 */
  private findAliveByMode(mode: string): PendingUiRequest | undefined {
    for (const req of this.pending.values()) {
      if (req.mode === mode && req.alive) return req
    }
    return undefined
  }

  /**
   * 把当前请求挂为 follower：发 focus 信号，然后等待原请求 exit。
   * follower 不 spawn 进程、不建临时文件，但有自己的 abort 处理。
   *
   * **follower 不应用 `timeoutMs`**：超时的语义是「没人操作这个窗口」，
   * 但窗口是 leader 派生的——让一个 follower 杀掉别人正在用的窗口不成立。
   * follower 跟随 leader 的生命周期结束（leader 超时时它也收到 `timedOut`）。
   */
  private joinAsFollower(
    leader: PendingUiRequest,
    opts: SpawnUiOptions,
    signal?: AbortSignal
  ): Promise<UiRequestResult> {
    this.logger.debug(
      `[ui-requests] mode=${opts.mode} already alive (pid=${leader.child.pid}), sending focus signal`
    )
    this.signalFocus(leader.child)

    const follower: PendingUiRequest = {
      id: randomUUID(),
      mode: opts.mode,
      ownerTaskId: opts.ownerTaskId,
      // follower 不持有自己的 child/paramFilePath——它们归 leader 管
      child: leader.child,
      paramFilePath: leader.paramFilePath,
      alive: true,
      resolve: () => {},
      reject: () => {},
      followers: []
    }
    leader.followers.push(follower)

    // AbortSignal：follower 自己断开时只 reject 自己，不影响 leader 和其他 follower
    const onAbort = () => {
      if (!follower.alive) return
      follower.alive = false
      this.logger.debug(`[ui-requests] follower aborted (leader=${leader.id})`)
      // 从 leader.followers 里移除，避免 leader exit 时再调我们
      const idx = leader.followers.indexOf(follower)
      if (idx >= 0) leader.followers.splice(idx, 1)
      follower.reject(new Error('UI request aborted by client disconnect'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })

    return new Promise<UiRequestResult>((resolve, reject) => {
      follower.resolve = (result) => {
        signal?.removeEventListener('abort', onAbort)
        resolve(result)
      }
      follower.reject = (err) => {
        signal?.removeEventListener('abort', onAbort)
        reject(err)
      }
    })
  }

  private cleanup(id: string, tmpDir: string): void {
    this.pending.delete(id)
    // 异步清理临时目录——不阻塞 exit 事件
    void rm(tmpDir, { recursive: true, force: true }).catch(() => {
      // 清理失败不影响主流程
    })
  }
}
