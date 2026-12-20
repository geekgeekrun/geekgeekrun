/**
 * TaskManagerService —— worker 进程管理（HTTP 通道侧）
 *
 * 与旧 `pm/daemon.js` 的核心管理逻辑**同进程、共享同一份 state**：
 * `workers` / `stoppedWorkers` / `stoppedTaskIds` / `pidToProcessInfoMap` /
 * `ownership` / `exitReports` 这些集合由 `pm/state.js` 导出，两扇门共同读写。
 *
 * 旧 JSONL 通道的 `start-worker` / `stop-worker` / `get-status` /
 * `worker-screenshot` 四条命令，与本 service 的 start/stop/get 方法操作的是
 * 同一批 worker。差异只在**广播通道**：旧通道经 JSONL socket，本 service 经
 * WebSocket 事件流。
 *
 * 迁移自旧 daemon.js 的核心函数时，保持了以下行为不变：
 *   - start 的幂等去重（同类任务已在运行则返回既有实例）
 *   - 停止先于启动到达的抢跑竞态防护
 *   - owner 三选一分派 + 自动回收（P2 owner 模型）
 *   - exit 处理器的退出原因判定 + 自动重启
 *   - P6 runtime.json 非默认 kind 时的 command/args 覆盖
 *   - 进程组级终止（stopWithEscalation → killTree → killProcessesMatching）
 */
import { Injectable, Logger } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {
  resolveRuntimeSync,
  type RuntimeSpec
} from '../runtime/runtime.js'
import * as shared from '../shared/state.js'
import { createTaskId, parseOwner } from '../shared/task-model.js'
import {
  spawnInOwnGroup,
  stopWithEscalation,
  killProcessesMatching
} from '../shared/process-group.js'
import { recordRunOutcome, shouldTripRestartLimit } from './restart-breaker.js'
import type { TerminalExitInfo } from '../notifications/terminal-notifier.js'
import { classifyError } from '@geekgeekrun/utils/analytics/error-classify.mjs'
import { getDaemonAnalytics } from '../analytics.js'

// 类型断言：shared 的形状由 state.js 的 export 决定
const sharedTyped = shared as unknown as {
  workers: Map<string, WorkerInfo>
  stoppedWorkers: Set<string>
  stoppedTaskIds: Set<string>
  pidToProcessInfoMap: Map<number, WorkerInfo>
  ownership: {
    assign: (taskId: string, owner: string) => void
    release: (taskId: string) => void
    /** owner 消失时取走其名下全部 taskId 并清空登记；detached 恒为空 */
    takeAllOwnedBy: (owner: string) => string[]
    ownerOf: (taskId: string) => string | null
  }
  /**
   * 退出报告。形状以实际写入方为准（`exit-report.controller.ts` 与本文件的失能回收）：
   * 此前这里断言的是 `{ code, message: string, detail?: string, source: string }`，
   * 与真实写入的 `{ code, message?, detail?: object, at }` 对不上——断言写错了不会报错，
   * 只会让后续按它写代码的人撞墙。
   */
  exitReports: Map<
    string,
    { code: string; message?: string; detail?: Record<string, unknown>; at?: number }
  >
}

// protocol 是 ESM，动态 import
let protocolReady: Promise<any> | null = null
function getProtocol() {
  if (!protocolReady) {
    protocolReady = import('@geekgeekrun/protocol/exit-reasons.mjs')
  }
  return protocolReady
}

// ── 类型 ────────────────────────────────────────────────────────────────────

export interface WorkerInfo {
  process: ReturnType<typeof import('node:child_process')['spawn']>
  status: 'running' | 'stopped' | 'exited'
  startTime: number
  restartCount: number
  runtimeStorage: {
    stepStatusMapByStepId: Record<string, unknown>
    sageTime?: unknown
  }
  command: string
  args: string[]
  env?: Record<string, string>
  workerId: string
  taskId: string
  owner: string
  runId: string
  workerMode: string
  /** 是否常驻——为 true 时不随 owner 会话退出而停 */
  persistent: boolean
  latestScreenshot?: string | null
  latestScreenshotAt?: number | null
  /**
   * 最近一次心跳。启动时以 spawn 时刻为基线——否则新任务会在第一次心跳到达前
   * 就被判失能。
   */
  lastHeartbeatAt: number
  /** 已被判失能、正在回收。防止判定轮询在进程尚未退出的这段时间里重复回收 */
  reclaiming?: boolean
  /**
   * 界面请求「立即结束」本次摸鱼模式。
   *
   * worker 在摸鱼等待期间按秒轮询 `consume`，读取即清除；任何新的摸鱼状态
   * 消息到达时也会清除，避免上一轮遗留的点击把下一轮摸鱼直接跳过。
   */
  sageTimeSkipRequested?: boolean
  socket?: unknown // JSONL socket 引用，HTTP 侧不关心
}

export interface StartTaskRequest {
  workerId: string
  command: string
  args: string[]
  env?: Record<string, string>
  /** owner 缺省为 detached（HTTP 侧没有 socket→session 的自动映射） */
  owner?: string
  /** 是否常驻——为 true 时不随 owner 会话退出而停；默认 false */
  persistent?: boolean
  /** 触发来源（用于埋点 run_started.trigger） */
  trigger?: 'ui' | 'mcp' | 'schedule' | 'restart' | 'other'
  workerKind?: string
}

function resolveWorkerMode(args: string[], workerId: string): string {
  const modeArg = args.find((arg) => arg.startsWith('--mode='))
  return modeArg ? modeArg.slice('--mode='.length) : workerId
}

export function classifyRunEnd({
  code,
  reasonCode,
  restartable,
  isStopped,
  shouldRestart
}: {
  code: number | null
  reasonCode: string
  restartable: boolean
  isStopped: boolean
  shouldRestart: boolean
}): 'completed' | 'failed' | 'stopped' | 'restarting' | 'crashed' {
  if (isStopped || reasonCode === 'USER_STOPPED') return 'stopped'
  if (shouldRestart) return 'restarting'
  if (reasonCode === 'NORMAL' || (code === 0 && !restartable)) return 'completed'
  if (code === null) return 'crashed'
  if (reasonCode === 'RESTART_LIMIT_EXCEEDED') return 'failed'
  return restartable ? 'restarting' : 'crashed'
}

export interface StartTaskResult {
  success: boolean
  workerId: string
  taskId?: string
  isAlreadyRunning?: boolean
  message?: string
}

export interface TaskStatusItem {
  workerId: string
  taskId: string
  owner: string
  status: string
  uptime: number
  restartCount: number
  command: string
  args: string[]
  pid: number | undefined
  screenshot: string | null
  screenshotAt: number | null
  /** 是否常驻（true=不随 owner 会话退出而停） */
  persistent: boolean
  /**
   * 任务的运行态快照，供界面在重新挂载后恢复进度。
   *
   * 此前这个字段只存在于内部的 `WorkerInfo` 上、初始化成 `{}` 后**从没被写过**，
   * 而且**不在本投影里**——于是界面那条「重新挂载后恢复运行态」的链路整条是死的：
   * 恢复不出 runRecordId（对话框不再出现）、也应用不出步骤状态（步骤永远全是待办）。
   */
  runtimeStorage: {
    stepStatusMapByStepId: Record<string, unknown>
    /** 摸鱼模式的最新状态（界面重新挂载后据此恢复进度与倒计时） */
    sageTime?: unknown
  }
}

// ── Service ─────────────────────────────────────────────────────────────────

/**
 * 用户主动停止时，留给任务收尾的时间。
 *
 * 与 `STOP_GRACE_MS`（8s）**刻意不同**：8s 是给守护进程自己发起的终止（失能回收）用的，
 * 那里没有人在等；而「结束任务」背后是一个盯着转圈按钮的人。2026-10-24 的日志里，
 * 两次停止都在 SIGTERM 后等满 8 秒才强杀（worker 卡在浏览器崩溃-重启循环里，
 * 退出路径被拖住），用户看到的就是「点了没反应」。
 *
 * 4 秒的下限由 worker 的退出上报决定：`exit-report.mjs` 的请求超时是 3s，
 * 再短就可能把「正在上报」的任务砍在中间。上限是观感——超过 4 秒，
 * 用户已经会怀疑按钮没生效。
 *
 * 只影响「用户/会话发起的停止」；失能回收仍走 8s 的默认值。
 */
export const USER_STOP_GRACE_MS = 4000

@Injectable()
export class TaskManagerService {
  private readonly logger = new Logger(TaskManagerService.name)
  private broadcastFn: ((msg: unknown) => void) | null = null

  /**
   * 每个 worker 最近的「短命运行」时间戳（见 `restart-breaker.ts`）。
   *
   * 只在这个 service 的内存里：守护进程重启后清零是可接受的——daemon 重启
   * 本身已经打断了重启风暴。用户手动重新启动一个任务时也会清零（那是新的意图）。
   */
  private readonly shortRunTimestamps = new Map<string, number[]>()

  /** 终态通知（由 bootstrap 注入；未注入时静默跳过） */
  private terminalNotifier: ((info: TerminalExitInfo) => Promise<void>) | null = null

  /** 从外部注入 WS 广播函数（bootstrapDaemonService 后调用） */
  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcastFn = fn
  }

  /** 从外部注入终态通知函数（bootstrapDaemonService 后调用） */
  setTerminalNotifier(fn: (info: TerminalExitInfo) => Promise<void>): void {
    this.terminalNotifier = fn
  }

  private broadcast(message: unknown): void {
    this.broadcastFn?.(message)
  }

  // ─── 派生 ──────────────────────────────────────────────────────────────

  async startTask(req: StartTaskRequest): Promise<StartTaskResult> {
    const { workerId, command, args, env, owner = 'detached', persistent = false, trigger, workerKind } = req

    // 幂等：同类任务已在运行则返回既有实例
    const existing = sharedTyped.workers.get(workerId)
    if (existing) {
      return {
        success: true,
        workerId,
        taskId: existing.taskId,
        isAlreadyRunning: true,
        message: `worker ${workerId} already running (task ${existing.taskId})`
      }
    }

    // 抢跑竞态防护：stop 先于 start 到达
    if (sharedTyped.stoppedWorkers.has(workerId)) {
      sharedTyped.stoppedWorkers.delete(workerId)
      this.broadcast({ type: 'worker-exited', workerId, code: 0, signal: null, restarting: false, restartCount: 0 })
      return { success: true, workerId, message: `worker ${workerId} cancelled (stop arrived before start)` }
    }

    // owner 合法性校验
    const parsed = parseOwner(owner)
    if (parsed.kind === 'detached' && owner !== 'detached') {
      this.logger.warn(`Invalid owner "${owner}", falling back to detached`)
    }

    // persistent=true → owner 强制为 detached（归属系统，不随任何会话退出而停）
    const effectiveOwner = persistent ? 'detached' : owner

    // 一次新的启动（用户点击、定时任务触发）是新的意图：清掉上一轮崩溃循环的计数，
    // 否则熔断过一次的任务在用户手动重开后会被历史记录立刻再次熔断。
    this.shortRunTimestamps.delete(workerId)

    const taskId = await this._spawnAndRegister({ workerId, command, args, env, owner: effectiveOwner, persistent, trigger, workerKind }, 0)
    return { success: true, workerId, taskId }
  }

  // startWorker 的核心——spawn + 注册 + exit 处理。与旧 daemon.js 同逻辑，
  // 区别在于 runtime 覆盖复用 daemon 包自己的 resolveRuntimeSync。
  private async _spawnAndRegister(
    { workerId, command, args, env, owner, persistent, trigger = 'other', workerKind }: StartTaskRequest,
    restartCount: number,
    /**
     * 自动重启时从上一次 worker 携带过来的摸鱼运行态。
     *
     * 只在这一个进程内存里传递，不落盘：用户重新启动任务（`startTask`）视为
     * 新一次运行，不携带；崩溃/异常退出的自动重启则保留计数与倒计时，
     * 新 worker 启动时会来取这份快照并续上。
     */
    carrySageTimeState?: unknown
  ): Promise<string> {
    const protocol = await getProtocol()
    const taskId = createTaskId()
    const runId = randomUUID()
    const workerMode = resolveWorkerMode(args, workerId)
    const runTrigger = restartCount > 0 ? 'restart' : trigger
    const resolvedOwner = owner ?? 'detached'
    const resolvedPersistent = persistent ?? false
    this.logger.debug(`spawning worker ${workerId} (task ${taskId})${restartCount > 0 ? ` restart #${restartCount}` : ''}`)

    // P6 runtime 覆盖：复用 daemon 包自己的 resolveRuntimeSync（已经过 13 单测）
    const runtimeSpec = resolveRuntimeSync()
    let finalCommand = command
    let finalArgs = args
    let finalEnv = env ?? {}

    if (runtimeSpec.kind !== 'electron' || runtimeSpec.execPath !== command) {
      // 非默认配置：覆盖 command/args/env
      finalCommand = runtimeSpec.execPath
      finalArgs = [...(runtimeSpec.args ?? []), ...args]
      finalEnv = { ...finalEnv, ...(runtimeSpec.env ?? {}) }
      this.logger.log(`[runtime] ${runtimeSpec.kind}: ${runtimeSpec.execPath}`)
    }

    const workerProcess = spawnInOwnGroup(finalCommand, finalArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ...finalEnv,
        GEEKGEEKRUND_WORKER_ID: workerId,
        GEEKGEEKRUND_TASK_ID: taskId,
        GEEKGEEKRUND_RESTART_COUNT: String(restartCount),
        GEEKGEEKRUN_RUN_ID: runId
      }
    })

    workerProcess.stdout?.on('data', (d: Buffer) => {
      this.logger.debug(`[${workerId}] ${d.toString().trim()}`)
    })
    workerProcess.stderr?.on('data', (d: Buffer) => {
      // 旧实现用的是 console.error。迁移时降成了 warn，导致按 error 过滤排障时
      // 会漏掉 worker 的全部 stderr（与 KI-5 同类）。改回 error。
      this.logger.error(`[${workerId}] ${d.toString().trim()}`)
    })

    // exit handler —— 与旧 daemon.js 同逻辑
    workerProcess.on('exit', (code, signal) => {
      const workerInfo = sharedTyped.pidToProcessInfoMap.get(workerProcess.pid!)
      if (workerInfo) {
        sharedTyped.pidToProcessInfoMap.delete(workerProcess.pid!)

        const isStopped = sharedTyped.stoppedTaskIds.has(taskId) || sharedTyped.stoppedWorkers.has(workerId)

        const reason = protocol.resolveExitReason({
          taskId,
          exitCode: code,
          wasStoppedByUser: isStopped,
          report: sharedTyped.exitReports.get(taskId) ?? null
        })

        // ── 崩溃循环熔断 ──────────────────────────────────────────────
        //
        // 只对「本来会重启」的退出计数：用户停止、正常退出、不可重启原因都不该
        // 进入崩溃循环的统计（它们本来就不会重启）。
        let effectiveReason = reason
        if (!isStopped && reason.restartable) {
          const exitAt = Date.now()
          const runDurationMs = exitAt - workerInfo.startTime
          const recentShortRuns = recordRunOutcome(
            this.shortRunTimestamps.get(workerId) ?? [],
            exitAt,
            runDurationMs
          )
          this.shortRunTimestamps.set(workerId, recentShortRuns)

          if (shouldTripRestartLimit(recentShortRuns, exitAt)) {
            const tripped = protocol.EXIT_REASON.RESTART_LIMIT_EXCEEDED
            effectiveReason = {
              code: tripped.code,
              message: tripped.message,
              source: 'synthesized',
              restartable: tripped.restartable
            }
            this.logger.warn(
              `worker ${workerId} 在 10 分钟内以「运行不足 60 秒」的方式退出 ${recentShortRuns.length} 次，` +
                '判定为崩溃循环，停止自动重启'
            )
            this.shortRunTimestamps.delete(workerId)
          }
        }

        // 退出码 0 = 正常退出，不重启。
        //
        // 此处原先还解析 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`——那是旧数字退出码
        // 时代的兼容路径，P8 的说明里就写着「随 P8 一并删除」，但没删。注入方早已移除
        // （见 run-common.ts），解析方留着只会让人以为它还有用；顺带它还有个老毛病：
        // `''.split(',').map(parseInt)` 会往集合里塞一个 NaN。
        const noAutoRestartSet = new Set<number>([0])
        // `code === null` 意味着**被信号杀死**（OOM 被内核 SIGKILL、外部 kill 等）。
        //
        // 旧实现是 `!noAutoRestartExitCodeSet.has(code)`：has(null) 为 false，
        // 于是信号致死交由 `reason.restartable` 决定，是可以重启的。迁移时写成了
        // `has(code ?? 0)`，null 被折成 0，而 0 恒在集合里 ⇒ 信号致死**永不重启**。
        // 这与紧邻注释「与旧 daemon.js 同逻辑」不符，是一次无意的语义收紧：
        // worker 被 Chromium 拖到 OOM 杀掉后就此停摆，用户只看到任务无声消失。
        // 这里恢复旧语义。（用户主动「停止」不受影响：那条路径 isStopped 已为 true。）
        const shouldRestart =
          effectiveReason.restartable && (code === null || !noAutoRestartSet.has(code))

        // 上报了未登记原因码时告警。
        //
        // 旧实现有这段，迁移时丢了。它的用途很具体：拼错的 code 反查不到，会按默认
        // 规则当成「可重启」，从而进入反复重启——归因线索没了，只剩一个每 2 秒重来一次
        // 的任务。宁可多打一行日志。
        if (reason.source === 'reported' && !protocol.EXIT_REASON[reason.code]) {
          this.logger.warn(
            `任务 ${workerId} 上报了未登记的退出原因「${reason.code}」，` +
              '按默认规则视为可重启。若这是拼写错误，它会导致反复重启。'
          )
        }

        const nextRestartCount = (workerInfo.restartCount || 0) + 1
        sharedTyped.stoppedTaskIds.delete(taskId)
        sharedTyped.exitReports.delete(taskId)
        sharedTyped.ownership.release(taskId)

        // 只退出当前实例（避免旧实例的退出把新实例抹掉）
        const isCurrentInstance = sharedTyped.workers.get(workerId) === workerInfo
        if (isCurrentInstance) {
          sharedTyped.workers.delete(workerId)
        }

        const runStatus = classifyRunEnd({
          code,
          reasonCode: effectiveReason.code,
          restartable: Boolean(effectiveReason.restartable),
          isStopped,
          shouldRestart: Boolean(shouldRestart && !isStopped)
        })
        const analytics = getDaemonAnalytics()
        const runDurationMs = Math.max(0, Date.now() - workerInfo.startTime)
        analytics.track('run_ended', {
          run_id: workerInfo.runId,
          worker_id: workerId,
          worker_mode: workerInfo.workerMode,
          status: runStatus,
          exit_reason_code: effectiveReason.code,
          duration_ms: runDurationMs,
          restart_count: workerInfo.restartCount
        })
        if (runStatus === 'restarting') {
          analytics.track('worker_restart_scheduled', {
            run_id: workerInfo.runId,
            worker_id: workerId,
            worker_mode: workerInfo.workerMode,
            restart_count: nextRestartCount,
            delay_ms: 2000
          })
        }
        if (
          runStatus === 'crashed' &&
          (reason.source !== 'reported' || !protocol.EXIT_REASON[effectiveReason.code])
        ) {
          analytics.track('client_error', {
            process_role: 'daemon',
            error_source: 'worker',
            error_code: classifyError(signal ? `signal ${signal}` : `exit ${code} ${effectiveReason.code}`),
            fatal: true,
            worker_mode: workerInfo.workerMode,
            run_id: workerInfo.runId
          })
        }

        this.broadcast({
          type: 'worker-exited',
          workerId,
          taskId,
          code,
          signal,
          reason: {
            code: effectiveReason.code,
            message: effectiveReason.message,
            detail: effectiveReason.detail,
            source: effectiveReason.source
          },
          restarting: shouldRestart && !isStopped,
          restartCount: nextRestartCount
        })

        // ── 终态通知 ──────────────────────────────────────────────────
        //
        // 只在「不会重启」的终态发：用户主动停止与正常退出不发。
        // fire-and-forget——通知是旁路信息，通知实现自己吞掉全部异常。
        if (
          !effectiveReason.restartable &&
          !isStopped &&
          effectiveReason.code !== 'NORMAL' &&
          effectiveReason.code !== 'USER_STOPPED' &&
          this.terminalNotifier
        ) {
          void this.terminalNotifier({
            workerId,
            taskId,
            reasonCode: effectiveReason.code,
            reasonMessage: effectiveReason.message,
            exitCode: code,
            signal,
            restartCount: nextRestartCount
          })
        }

        // 自动重启 —— 固定 2s 后重来，**不做退避**。
        //
        // 用户拍板：重试退避只保留在「浏览器进程启动」那一层
        // （`packages/utils/browser-launch-backoff.mjs`——浏览器起不来时
        // 5s → 10s → 20s → 40s → 60s，6 次耗尽后终态退出）。
        // 进程级这里只负责把「可重启的退出」重新拉起来，等待时间是固定值：
        // 两级都退避会把同一个故障惩罚两次，时间线也没法向用户解释。
        if (shouldRestart && !isStopped && isCurrentInstance) {
          setTimeout(() => {
            if (!sharedTyped.workers.has(workerId) && !sharedTyped.stoppedWorkers.has(workerId)) {
              void this._spawnAndRegister(
                {
                  workerId,
                  command,
                  args,
                  env,
                  owner,
                  persistent: workerInfo.persistent,
                  trigger: 'restart',
                  workerKind
                },
                nextRestartCount,
                // 进程重启不打断摸鱼节奏：新 worker 会来取这份快照续上计数/倒计时
                workerInfo.runtimeStorage.sageTime
              )
            } else if (sharedTyped.stoppedWorkers.has(workerId)) {
              sharedTyped.stoppedWorkers.delete(workerId)
              this.broadcast({ type: 'worker-exited', workerId, code, signal, restarting: false, restartCount: nextRestartCount })
            }
          }, 2000)
        } else if (sharedTyped.stoppedWorkers.has(workerId)) {
          sharedTyped.stoppedWorkers.delete(workerId)
        }
      } else {
        if (sharedTyped.stoppedWorkers.has(workerId)) {
          sharedTyped.stoppedWorkers.delete(workerId)
        }
      }
    })

    workerProcess.on('error', (err) => {
      this.logger.error(`worker ${workerId} spawn error: ${err.message}`)
    })

    const workerInfo: WorkerInfo = {
      process: workerProcess as unknown as WorkerInfo['process'],
      status: 'running',
      startTime: Date.now(),
      restartCount,
      runtimeStorage: {
        stepStatusMapByStepId: {},
        ...(carrySageTimeState ? { sageTime: carrySageTimeState } : {})
      },
      lastHeartbeatAt: Date.now(),
      command: finalCommand,
      args: finalArgs,
      env: finalEnv,
      workerId,
      taskId,
      owner: resolvedOwner,
      persistent: resolvedPersistent,
      runId,
      workerMode
    }
    sharedTyped.workers.set(workerId, workerInfo)
    sharedTyped.pidToProcessInfoMap.set(workerProcess.pid!, workerInfo)
    sharedTyped.ownership.assign(taskId, resolvedOwner)
    this.broadcastStatus()
    getDaemonAnalytics().track('run_started', {
      run_id: runId,
      worker_id: workerId,
      worker_mode: workerMode,
      worker_kind: workerKind ?? (runTrigger === 'mcp' ? 'agent' : runTrigger === 'schedule' ? 'scheduled' : 'ui-worker'),
      trigger: runTrigger,
      restart_count: restartCount
    })

    return taskId
  }

  // ─── 存活判定 ──────────────────────────────────────────────────────────

  /** 任务上报心跳。worker 不在表里时返回 false（它已被回收） */
  recordHeartbeat(workerId: string): boolean {
    const info = sharedTyped.workers.get(workerId)
    if (!info) return false
    info.lastHeartbeatAt = Date.now()
    return true
  }

  /** 供存活判定读取的最小视图 */
  listLiveness(): Array<{ workerId: string; lastHeartbeatAt: number }> {
    return [...sharedTyped.workers.values()].map((info) => ({
      workerId: info.workerId,
      lastHeartbeatAt: info.lastHeartbeatAt
    }))
  }

  /**
   * 从挂起中恢复：把所有任务的心跳基线重置到此刻。
   *
   * 机器休眠时守护进程自己也被冻结，醒来后所有任务的「上次心跳」都已过期，
   * 但它们可能个个都好好的。重置等于重新给一个完整的宽限窗口，
   * 真死的任务至多晚一个窗口被发现。
   */
  resetHeartbeatBaseline(): void {
    const now = Date.now()
    for (const info of sharedTyped.workers.values()) {
      info.lastHeartbeatAt = now
    }
    this.logger.log('检测到进程曾被挂起（机器休眠等），已重置全部任务的心跳基线')
  }

  /**
   * 回收失去响应的任务。
   *
   * 与 `stopTask()` 的区别在**退出原因**：这不是用户主动停止。
   * 走 `stopTask` 会把 taskId 记进 `stoppedTaskIds`，退出时被判成 `USER_STOPPED`
   * （不可重启）——那既不实，也让「失能后自动恢复」无从谈起。
   * 这里改为先写一份退出报告，再按同样的升级策略终止。
   */
  async reclaimUnresponsiveTask(workerId: string): Promise<boolean> {
    const info = sharedTyped.workers.get(workerId)
    if (!info || info.reclaiming) return false
    info.reclaiming = true

    const protocol = await getProtocol()
    const silentMs = Date.now() - info.lastHeartbeatAt
    this.logger.warn(
      `任务 ${workerId}（task ${info.taskId}）已 ${Math.round(silentMs / 1000)}s 没有心跳，判定失去响应，开始回收`
    )
    sharedTyped.exitReports.set(info.taskId, {
      code: 'TASK_UNRESPONSIVE',
      message: protocol.EXIT_REASON.TASK_UNRESPONSIVE.message,
      detail: { silentMs },
      at: Date.now()
    })
    this.broadcast({
      type: 'task-unresponsive',
      workerId,
      taskId: info.taskId,
      silentMs
    })

    stopWithEscalation(info.process as never, {
      onEscalate: (path: string) => {
        this.logger.warn(`失能任务 ${workerId} 升级终止：${path}`)
        killProcessesMatching(info.taskId)
      }
    })
    // **不在这里摘除登记**，交给进程的 exit 处理器去摘。
    //
    // 此前这里照抄 `stopTask` 写了 `workers.delete(workerId)`，而 exit 处理器是靠
    // 「`workers.get(workerId)` 是否仍是自己」来判定「是不是当前实例」、进而决定重启的——
    // 提前摘掉，它就把这次退出当成「旧实例的退出」，**不重启**；
    // 可广播里的 `restarting` 又只看原因与退出码，照样写 `true`。结果是界面被告知
    // 「会重启」，实际一直没有。`stopTask` 提前摘除是对的（用户停止本来就不该重启），
    // 失能回收恰恰相反：它的原因被设计成可重启。
    setTimeout(() => this.broadcastStatus(), 500)
    return true
  }

  // ─── 停止 ──────────────────────────────────────────────────────────────

  stopTask(workerId: string): { stopped: boolean; reason: string; taskId?: string } {
    const workerInfo = sharedTyped.workers.get(workerId)

    if (workerInfo) {
      sharedTyped.stoppedTaskIds.add(workerInfo.taskId)
      this.logger.log(`stopping worker ${workerId} (task ${workerInfo.taskId})`)
    } else {
      // 抢跑竞态：worker 还没起来就被请求停止
      sharedTyped.stoppedWorkers.add(workerId)
      this.logger.log(`worker ${workerId} not running, recorded as stop-pending`)
      this.broadcast({ type: 'worker-disconnected', workerId, message: `worker ${workerId} stop-pending` })
      setTimeout(() => this.broadcastStatus(), 500)
      return { stopped: true, reason: 'recorded as stop-pending' }
    }

    // 先礼后兵：SIGTERM → 4s 宽限期 → 强杀整树
    //
    // 宽限期比 `STOP_GRACE_MS`（8s）短：这是用户点的「结束任务」，不是守护进程
    // 自己判定的失能回收。用户停手之后，界面那个转圈的按钮等的正是这次退出。
    stopWithEscalation(workerInfo.process as never, {
      graceMs: USER_STOP_GRACE_MS,
      onEscalate: (path: string) => {
        this.logger.warn(`worker ${workerId} escalated to ${path}`)
        const swept = killProcessesMatching(workerInfo.taskId)
        if (swept.length) {
          this.logger.warn(`worker ${workerId} residue cleaned by taskId marker: ${swept.join(', ')}`)
        }
      }
    })
    sharedTyped.workers.delete(workerId)

    this.broadcast({ type: 'worker-disconnected', workerId, message: `worker ${workerId} stopping` })
    setTimeout(() => this.broadcastStatus(), 500)
    return { stopped: true, reason: 'sent SIGTERM', taskId: workerInfo.taskId }
  }

  /**
   * owner 消失：停止其名下全部 task。
   *
   * 归属不变式（`openspec/specs/daemon-lifecycle`）的执行点。此前 `OwnershipRegistry`
   * 只有 assign/release 被调用，`takeAllOwnedBy` 全仓无生产消费方——数据结构建好了、
   * 单测也齐，就是没有人在会话断开时去用它，于是「owner 消失 ⇒ 其名下 task 停止」
   * 这条不变式在生产里从不成立。
   *
   * `detached` 恒返回空列表（登记表本就不记它），因此常驻任务不会被连坐。
   *
   * @returns 实际被停止的 workerId 列表
   */
  stopTasksOwnedBy(owner: string): string[] {
    const taskIds = sharedTyped.ownership.takeAllOwnedBy(owner)
    if (taskIds.length === 0) {
      return []
    }
    // taskId -> workerId：只停「当前实例仍是这个 taskId」的那一个。
    // 同一个 workerId 可能已经重启成了新实例，那一次运行不属于这个 owner。
    const stopped: string[] = []
    for (const taskId of taskIds) {
      for (const [workerId, info] of sharedTyped.workers.entries()) {
        if (info.taskId !== taskId) {
          continue
        }
        this.logger.log(`owner ${owner} 消失，回收 worker ${workerId} (task ${taskId})`)
        const result = this.stopTask(workerId)
        if (result.stopped) {
          stopped.push(workerId)
        }
        break
      }
    }
    return stopped
  }

  /**
   * 守护进程自身退出前：停掉所有**可回收**的任务。
   *
   * 「可回收」= 有 owner（session / schedule）。显式常驻（detached）的任务按定义
   * 不随任何人消亡，守护进程退出也不该带走它们——它们本来就是为「脱离界面继续跑」
   * 而声明的。
   */
  stopAllReclaimableTasks(): string[] {
    const stopped: string[] = []
    for (const [workerId, info] of [...sharedTyped.workers.entries()]) {
      const owner = sharedTyped.ownership.ownerOf(info.taskId)
      if (!owner || owner === 'detached') {
        continue
      }
      if (this.stopTask(workerId).stopped) {
        stopped.push(workerId)
      }
    }
    return stopped
  }

  // ─── 状态查询 ───────────────────────────────────────────────────────────

  listTasks(): TaskStatusItem[] {
    const items: TaskStatusItem[] = []
    for (const [workerId, info] of sharedTyped.workers.entries()) {
      items.push({
        workerId,
        taskId: info.taskId,
        owner: info.owner,
        persistent: info.persistent,
        status: info.status,
        uptime: Date.now() - info.startTime,
        restartCount: info.restartCount ?? 0,
        command: info.command,
        args: info.args,
        pid: info.process?.pid,
        screenshot: info.latestScreenshot ?? null,
        screenshotAt: info.latestScreenshotAt ?? null,
        runtimeStorage: info.runtimeStorage
      })
    }
    return items
  }

  getTask(workerId: string): TaskStatusItem | null {
    const info = sharedTyped.workers.get(workerId)
    if (!info) return null
    return {
      workerId,
      taskId: info.taskId,
      owner: info.owner,
      persistent: info.persistent,
      status: info.status,
      uptime: Date.now() - info.startTime,
      restartCount: info.restartCount ?? 0,
      command: info.command,
      args: info.args,
      pid: info.process?.pid,
      screenshot: info.latestScreenshot ?? null,
      screenshotAt: info.latestScreenshotAt ?? null,
      runtimeStorage: info.runtimeStorage
    }
  }

  /** 被 worker-screenshot 事件调用——缓存最新截图 */
  cacheScreenshot(workerId: string, screenshot: string): boolean {
    const info = sharedTyped.workers.get(workerId)
    if (info) {
      info.latestScreenshot = screenshot
      info.latestScreenshotAt = Date.now()
      this.broadcastStatus()
      return true
    }
    return false
  }

  /**
   * 转发 worker 给 GUI 的消息（前置检查步骤状态等）。
   * 走 HTTP 进入 daemon → daemon 通过 WebSocket broadcast 给所有 GUI 客户端。
   * 返回是否接受（worker 已不存在即拒绝）。
   */
  relayGuiMessage(workerId: string, data: unknown): boolean {
    const info = sharedTyped.workers.get(workerId)
    if (!info) {
      return false
    }
    this.recordStepStatus(info, data)
    this.recordSageTimeState(info, data)
    this.broadcast({ type: 'worker-to-gui-message', workerId, data })
    return true
  }

  /**
   * 记录摸鱼模式的运行态快照。
   *
   * 与步骤状态同理：广播只对当时在线的界面有效，界面重新挂载后要能从
   * `runtimeStorage` 里恢复倒计时与进度，而不是等下一次状态推送（可能几分钟后）。
   *
   * 同时把上一轮遗留的「立即结束」请求清掉——一条新的摸鱼状态说明 worker
   * 已经在推进自己的节奏，旧点击不该跨轮生效。
   */
  private recordSageTimeState(info: WorkerInfo, data: unknown): void {
    if (!data || typeof data !== 'object') return
    const msg = data as { type?: unknown; state?: unknown }
    if (msg.type !== 'sage-time-state') return
    if (!msg.state || typeof msg.state !== 'object') return
    info.runtimeStorage.sageTime = msg.state
    info.sageTimeSkipRequested = false
  }

  /**
   * 取任务最近一次上报的摸鱼运行态。
   *
   * worker 重启后启动时会来取它并续上计数/倒计时；界面也通过任务列表里的
   * `runtimeStorage.sageTime` 拿到同一份。仅内存存在，进程退出即失效。
   */
  getSageTimeState(workerId: string): unknown | null {
    const info = sharedTyped.workers.get(workerId)
    return info?.runtimeStorage.sageTime ?? null
  }

  /** 界面请求立即结束本次摸鱼；worker 不在时返回 false */
  requestSageTimeSkip(workerId: string): boolean {
    const info = sharedTyped.workers.get(workerId)
    if (!info) return false
    info.sageTimeSkipRequested = true
    return true
  }

  /** worker 轮询：是否有待处理的「立即结束」请求（读取即清除） */
  consumeSageTimeSkipRequest(workerId: string): boolean {
    const info = sharedTyped.workers.get(workerId)
    if (!info) return false
    const requested = info.sageTimeSkipRequested === true
    info.sageTimeSkipRequested = false
    return requested
  }

  /**
   * 把前置检查的步骤状态记进任务的运行态快照。
   *
   * 广播是**一次性**的：界面只有当时在线才收得到。界面一旦重新挂载
   * （切换页面、重开窗口），此前的进度就无从得知——于是对话框不再出现、
   * 步骤退回全是待办，而任务其实还在跑。这里留一份快照，让界面能重新取回。
   *
   * 只认前置检查这一类消息；其余 GUI 消息原样转发、不记录。
   */
  private recordStepStatus(info: WorkerInfo, data: unknown): void {
    if (!data || typeof data !== 'object') return
    const msg = data as {
      type?: unknown
      step?: { id?: unknown; status?: unknown }
      runRecordId?: unknown
    }
    if (msg.type !== 'prerequisite-step-by-step-check') return
    const stepId = msg.step?.id
    if (typeof stepId !== 'string') return
    info.runtimeStorage.stepStatusMapByStepId[stepId] = {
      step: msg.step,
      runRecordId: msg.runRecordId
    }
  }

  /**
   * worker 协作式退出询问。
   * 当前实现：只有当 worker 还在任务表里就回 false（"不应该退出"）——
   * 真正的退出由 owner 模型/进程组清理触发。保留接口是为了跟旧 JSONL 协议行为对齐。
   */
  checkShouldExit(workerId: string): boolean {
    return !sharedTyped.workers.has(workerId)
  }

  // ─── 内部 ──────────────────────────────────────────────────────────────

  private broadcastStatus(): void {
    this.broadcast({ type: 'status', workers: this.listTasks() })
  }
}
