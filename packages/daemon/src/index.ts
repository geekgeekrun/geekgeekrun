import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AddressInfo } from 'node:net'
import type { Server as HttpServer } from 'node:http'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from './app.module.js'
import { attachEventsServer, EVENTS_PATH } from './events/events-server.js'
import { SessionRegistry } from './sessions/session-registry.js'
import { UiRequestsService } from './ui/ui-requests.service.js'
import { ConfigController } from './config/config.controller.js'
import { FilterConfigureController } from './filters/filter-configure.controller.js'
import { ResumesController } from './resumes/resumes.controller.js'
import { ConfigService } from './config/config.service.js'
import { createTerminalNotifier } from './notifications/terminal-notifier.js'
import { ScheduleService } from './schedules/schedule.service.js'
import { TaskManagerService } from './tasks/task-manager.service.js'
import { DaemonContext } from './runtime/daemon-context.js'
import {
  getLockFilePath,
  removeLockFile,
  writeLockFile,
  type DaemonLockFileContent
} from './runtime/lock-file.js'
import { IdleSupervisor, type IdleCounts } from './lifecycle/idle-supervisor.js'
import { startLivenessSupervisor } from './lifecycle/liveness-supervisor.js'
import { acquireSingletonLock } from './runtime/singleton.js'
import { readScheduleCount } from './lifecycle/schedules.js'
import { sessionOwner } from './shared/task-model.js'
import { closeDataSource } from './data/data-source.js'
import { DAEMON_APP_VERSION_ENV_KEY } from '@geekgeekrun/protocol/spawn-contract.mjs'
import { getDaemonAnalytics, initDaemonAnalytics } from './analytics.js'

export { EVENTS_PATH }
export { getLockFilePath, readLockFile, removeLockFile } from './runtime/lock-file.js'
export type { DaemonLockFileContent } from './runtime/lock-file.js'
export { isAllowedHost, isAllowedOrigin, authorizeRequest } from './auth/authorize.js'
export { IdleSupervisor, isIdle, GRACE_STARTUP_MS, GRACE_IDLE_MS } from './lifecycle/idle-supervisor.js'
export { readScheduleCount, getScheduleFilePath } from './lifecycle/schedules.js'
export { acquireSingletonLock, classifyExistingLock } from './runtime/singleton.js'
export { isProcessAlive, readProcessStartTime } from './runtime/process-identity.js'

const require_ = createRequire(import.meta.url)

function resolveOwnVersion(): string {
  try {
    return (require_('../package.json') as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

/**
 * 界面注入的版本号。
 *
 * 守护进程以 `ELECTRON_RUN_AS_NODE` 运行时，进程里没有 `electron.app`；而锁文件、
 * `/healthz` 与 `/api/skills` 的 `appVersion` 仍需与界面一致，所以由拉起方经环境变量
 * 传入，缺省才回退到守护进程包自身的版本号。
 */
function resolveInjectedVersion(): string | undefined {
  const injected = process.env[DAEMON_APP_VERSION_ENV_KEY]?.trim()
  return injected ? injected : undefined
}

/**
 * 守护进程自身使用 Node 模式时，不能把这个开关留给子进程。
 *
 * 界面以 `ELECTRON_RUN_AS_NODE=1` 拉起守护进程，但它派生的界面窗口与 worker 必须
 * 继续是普通 Electron 进程——否则窗口根本起不来。变量在这里从自身环境移除；
 * 将来若某个子进程确实需要 Node 语义，由该派生点显式加回。
 */
function scrubNodeModeEnv(): void {
  delete process.env.ELECTRON_RUN_AS_NODE
}

export interface DaemonServiceHandle {
  readonly port: number
  readonly token: string
  readonly lockFilePath: string
  sessionCount(): number
  /** 空转判定当前看到的三项计数（诊断与测试用） */
  getCounts(): IdleCounts
  /** 是否正在倒计时退出（诊断与测试用） */
  isCountingDownToExit(): boolean
  broadcast(message: unknown): void
  close(): Promise<void>
}

export interface BootstrapOptions {
  /** 覆盖写进锁文件的版本号；缺省取本包 package.json */
  version?: string
  /** 覆盖锁文件路径，仅测试用 */
  lockFilePath?: string
  /** 显式常驻，不做空转退出（开发 / 服务化） */
  keepAlive?: boolean
  /** 判定空转后的动作。缺省为关闭服务并以 0 退出进程。 */
  onIdleExit?: (reason: string) => void
  /** 覆盖空转判定的时间参数，仅测试用 */
  idleTimings?: { startupGraceMs?: number; idleGraceMs?: number; tickMs?: number }
  /** 覆盖 WS 心跳间隔，仅测试用 */
  heartbeatIntervalMs?: number
}

/**
 * 启动守护进程的本地服务端。
 *
 * 绑定 `127.0.0.1:0`——回环是硬约束，随机端口既避开与用户机器上其它服务撞车，
 * 也因为端口占用状态不足以判断「服务是否在运行」（P2 的单例仲裁走锁文件而非端口）。
 *
 * P8：守护进程已自包含所有运行态（worker 表、会话、退出原因），不再需要外部
 * 注入 legacy 状态或退出记录器。拉起方只需调用本函数即可。
 */
export async function bootstrapDaemonService(
  options: BootstrapOptions = {}
): Promise<DaemonServiceHandle> {
  // 必须早于任何子进程派生：守护进程自己的 Node 模式不能漏给界面窗口与 worker
  scrubNodeModeEnv()
  const ctx = new DaemonContext({
    token: randomUUID(),
    version: options.version ?? resolveInjectedVersion() ?? resolveOwnVersion()
  })
  initDaemonAnalytics({ appVersion: ctx.version })

  const app: NestExpressApplication = await NestFactory.create(
    AppModule.register(ctx),
    {
      // 守护进程本身没有终端可看，Nest 的启动横幅只会污染日志
      logger: ['error', 'warn']
    }
  )

  // 多份简历（含长描述与导入出的教育经历）会让 /api/config 的请求体远超
  // Express 默认的 100KB；提高上限，避免保存被 413 拦下后退化为直接落盘。
  app.useBodyParser('json', { limit: '2mb' })

  // 渲染层跨域直连：dev 下页面 origin 是 http://localhost:5173，生产是 file://
  // （origin 为 null），fetch 127.0.0.1:<port> 都属跨域——不开 CORS 的话所有
  // 数据页请求都会在 preflight 被 Chromium 拦下，页面只能拿到空数据。
  // 安全性不受影响：daemon 只绑 127.0.0.1，鉴权仍靠 Bearer token。
  // methods 必须覆盖所有控制器用到的动词：渲染层是跨域直连，少一个动词就是
  // 该动词的全部请求在 preflight 被拦（曾漏 DELETE/PUT，筛选历史删不掉）。
  // service.test.ts 有扫描控制器的断言，新增动词忘了在这里补会红。
  app.enableCors({
    origin: '*',
    allowedHeaders: 'Authorization, Content-Type',
    methods: 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
  })

  await app.listen(0, '127.0.0.1')

  const httpServer = app.getHttpServer() as HttpServer
  const address = httpServer.address() as AddressInfo
  ctx.setPort(address.port)

  const sessions = app.get(SessionRegistry)
  const taskManager = app.get(TaskManagerService)
  const events = attachEventsServer({
    httpServer,
    sessions,
    ctx,
    // 归属不变式的执行点：会话消失 ⇒ 停掉它名下的 task（detached 不受影响）
    onSessionGone: (sessionId) => {
      const stopped = taskManager.stopTasksOwnedBy(sessionOwner(sessionId))
      if (stopped.length) {
        console.log(`[daemon] 会话 ${sessionId} 断开，已回收任务: ${stopped.join(', ')}`)
      }
    },
    heartbeatIntervalMs: options.heartbeatIntervalMs
  })

  // 把事件通道广播函数注入各 service
  const uiRequests = app.get(UiRequestsService)
  uiRequests.setBroadcast(events.broadcast)
  taskManager.setBroadcast(events.broadcast)
  // 终态通知：任务以不可重启原因结束时给用户发一条钉钉（未配置 token 时静默跳过）
  const configService = app.get(ConfigService)
  taskManager.setTerminalNotifier(
    createTerminalNotifier({
      readConfig: (name) => configService.get(name),
      log: (message) => console.warn(message)
    })
  )
  // 配置变更也要广播——界面与 worker 据此感知热更新
  app.get(ConfigController).setBroadcast(events.broadcast)
  app.get(FilterConfigureController).setBroadcast(events.broadcast)
  app.get(ResumesController).setBroadcast(events.broadcast)

  // 定时调度：守护进程在的时候按 schedules 表触发任务。
  // 注意它与 IdleSupervisor 的关系——`readScheduleCount() > 0` 时守护进程不空转退出，
  // 正是为了让这个扫描循环有机会跑起来。
  const scheduleService = app.get(ScheduleService)
  scheduleService.setBroadcast(events.broadcast)
  scheduleService.start()

  const lockFilePath = options.lockFilePath ?? getLockFilePath()
  const lockContent: DaemonLockFileContent = {
    pid: process.pid,
    port: ctx.port,
    token: ctx.token,
    startedAt: ctx.startedAt,
    version: ctx.version
  }
  writeLockFile(lockContent, lockFilePath)

  // 进程被正常结束时清理锁文件；被 SIGKILL 时清理不掉，那是 P2 的陈旧锁接管要解决的
  const onExit = (): void => {
    removeLockFile(lockFilePath)
  }
  process.once('exit', onExit)

  /**
   * 信号处理。
   *
   * 此前只挂了 `process.once('exit')`。Node 在**无监听**时对 SIGTERM / SIGINT 的
   * 默认处理是直接终止进程，**不会**触发 `'exit'` 事件——于是锁文件残留、
   * 运行中的任务成为孤儿。原注释只承认了 SIGKILL（那确实拦不住），漏掉了 SIGTERM，
   * 而 SIGTERM 恰恰是「优雅停止」的常规信号：服务化托管、`kill <pid>` 默认值、
   * 以及这套代码自己停子进程时用的，都是它。
   *
   * 收到信号时要做两件事：停掉非 detached 的任务（常驻任务按定义不受影响），
   * 再走正常的 close() 清理锁文件与服务端。
   */
  const signalHandlers = new Map<NodeJS.Signals, () => void>()
  let daemonExitReason: 'normal' | 'idle' | 'user_quit' | 'signal' | 'fatal' = 'normal'
  const onSignal = (signal: NodeJS.Signals) => (): void => {
    daemonExitReason = 'signal'
    console.log(`[daemon] 收到 ${signal}，开始优雅退出`)
    for (const [sig, handler] of signalHandlers) {
      process.off(sig, handler)
    }
    try {
      const stopped = taskManager.stopAllReclaimableTasks()
      if (stopped.length) {
        console.log(`[daemon] 退出前已停止任务: ${stopped.join(', ')}`)
      }
    } catch (err) {
      console.error('[daemon] 退出前停止任务失败:', err)
    }
    const finish = () => process.exit(0)
    void close().then(finish, finish)
  }
  for (const signal of ['SIGTERM', 'SIGINT'] as NodeJS.Signals[]) {
    const handler = onSignal(signal)
    signalHandlers.set(signal, handler)
    process.on(signal, handler)
  }

  const getCounts = (): IdleCounts => ({
    sessions: sessions.size,
    tasks: taskManager.listTasks().length,
    schedules: readScheduleCount()
  })

  // 任务存活判定：任务卡住但进程不退时，把它回收掉，别让它长期占住任务名。
  // 注意它与「空转退出」是两件事：那个管「没人用了就退」，这个管「有人但不动了」。
  const livenessSupervisor = startLivenessSupervisor({
    listTasks: () => taskManager.listLiveness(),
    onUnresponsive: (workerId) => {
      void taskManager.reclaimUnresponsiveTask(workerId)
    },
    onResumeFromSuspend: () => taskManager.resetHeartbeatBaseline()
  })

  // 先声明后赋值：close() 会引用它，而它的 onExit 又要引用 close()
  let idleSupervisor: IdleSupervisor | null = null
  let closed = false
  const close = async (): Promise<void> => {
    if (closed) {
      return
    }
    closed = true
    idleSupervisor?.stop()
    livenessSupervisor.stop()
    scheduleService.stop()
    // 显式摘除：同一进程内多次启停（测试、以及将来的重启路径）会累积监听器
    process.off('exit', onExit)
    for (const [sig, handler] of signalHandlers) {
      process.off(sig, handler)
    }
    signalHandlers.clear()
    removeLockFile(lockFilePath)
    await events.close()
    await app.close()
    // 释放 better-sqlite3 文件句柄；Windows 上不释放会让临时目录删除/覆盖安装 EBUSY
    await closeDataSource()
    await getDaemonAnalytics().shutdown({ exitReason: daemonExitReason, timeoutMs: 1000 })
  }

  idleSupervisor = new IdleSupervisor({
    getCounts,
    keepAlive: options.keepAlive ?? false,
    ...(options.idleTimings ?? {}),
    onExit: (reason) => {
      daemonExitReason = 'idle'
      console.log(`[daemon] 空转（无会话、无任务、无定时任务），自行退出：${reason}`)
      const finish = () => process.exit(0)
      void close().then(finish, finish)
    },
    ...(options.onIdleExit ? { onExit: options.onIdleExit } : {})
  })
  idleSupervisor.start()
  const supervisor = idleSupervisor

  return {
    port: ctx.port,
    token: ctx.token,
    lockFilePath,
    sessionCount: () => sessions.size,
    getCounts,
    isCountingDownToExit: () => supervisor.isCountingDown,
    broadcast: events.broadcast,
    close
  }
}


/**
 * 探活：锁文件里记的那个实例还在服务吗？
 *
 * 用 `/healthz`——它免令牌，正是为了让「拿到令牌之前就能判断有没有活着的实例」
 * 成为可能（P1 design D4）。
 */
async function probeExistingInstance(lock: DaemonLockFileContent): Promise<boolean> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1_500)
    try {
      const res = await fetch(`http://127.0.0.1:${lock.port}/healthz`, {
        signal: controller.signal
      })
      if (!res.ok) {
        return false
      }
      const body = (await res.json()) as { ok?: boolean; pid?: number }
      // 端口对上了还不够：得确认那头确实是锁文件记的那个进程，
      // 否则一个恰好占着同一端口的无关服务就会把我们挡在门外。
      return body?.ok === true && body?.pid === lock.pid
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return false
  }
}

export type StartOutcome =
  /** 本实例取得了锁并正在提供服务 */
  | { outcome: 'serving'; handle: DaemonServiceHandle }
  /** 已有实例在服务：复用它，本进程应当以 0 退出 */
  | { outcome: 'reuse'; lock: DaemonLockFileContent }
  /** 没能取得锁且不宜强行启动 */
  | { outcome: 'giveup'; reason: string }

/**
 * 带单例仲裁的启动入口。
 *
 * 与 `bootstrapDaemonService()` 的分工：后者是「无条件提供服务」的原语（测试与
 * 内部使用），本函数在它之前加上仲裁——同一运行时目录下至多一个实例。
 */
export async function startSingletonDaemonService(
  options: BootstrapOptions = {}
): Promise<StartOutcome> {
  const lockFilePath = options.lockFilePath ?? getLockFilePath()
  const acquired = await acquireSingletonLock({
    lockFilePath,
    probe: (lock) => probeExistingInstance(lock)
  })

  if (acquired.outcome === 'reuse') {
    return { outcome: 'reuse', lock: acquired.lock }
  }
  if (acquired.outcome === 'giveup') {
    return { outcome: 'giveup', reason: acquired.reason }
  }

  try {
    // 锁已在手，bootstrap 只管把内容写进去（它会覆盖这个占位的空文件）
    const handle = await bootstrapDaemonService({ ...options, lockFilePath })
    return { outcome: 'serving', handle }
  } catch (err) {
    // 启动失败就把锁还回去，否则下一次启动会撞上一个谁都用不了的陈旧锁
    acquired.release()
    throw err
  }
}

/**
 * CLI 入口：`node packages/daemon/dist/index.js [--keep-alive]`。
 *
 * 之前 dist/index.js 只有导出、没有启动逻辑，`pnpm start` 会**立即以 0 退出**；
 * MCP 的自动拉起也因此判定「daemon exited immediately」。只有本文件被直接执行时
 * 才启动服务——被 `@geekgeekrun/daemon` import 时保持纯导出，供测试与界面使用。
 */
const invokedDirectly = (() => {
  if (typeof process.argv[1] !== 'string') return false
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
})()

if (invokedDirectly) {
  void (async () => {
    const started = await startSingletonDaemonService({
      keepAlive: process.argv.includes('--keep-alive')
    })
    if (started.outcome === 'serving') {
      console.log(`[daemon] listening on 127.0.0.1:${started.handle.port}`)
    } else if (started.outcome === 'reuse') {
      console.log(
        `[daemon] 已有实例在服务（pid ${started.lock.pid}, port ${started.lock.port}），本实例退出`
      )
      process.exit(0)
    } else {
      console.error(`[daemon] 未能取得单例锁，本实例退出：${started.reason}`)
      process.exit(1)
    }
  })().catch((err) => {
    console.error('[daemon] 启动失败:', err)
    process.exit(1)
  })
}
