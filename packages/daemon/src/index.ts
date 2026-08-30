import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import type { Server as HttpServer } from 'node:http'
import { NestFactory } from '@nestjs/core'
import type { INestApplication } from '@nestjs/common'
import { AppModule } from './app.module.js'
import { attachEventsServer, EVENTS_PATH } from './events/events-server.js'
import { SessionRegistry } from './sessions/session-registry.js'
import { UiRequestsService } from './ui/ui-requests.service.js'
import { DaemonContext } from './runtime/daemon-context.js'
import {
  getLockFilePath,
  removeLockFile,
  writeLockFile,
  type DaemonLockFileContent
} from './runtime/lock-file.js'
import { IdleSupervisor, type IdleCounts } from './lifecycle/idle-supervisor.js'
import { acquireSingletonLock } from './runtime/singleton.js'
import type { ExitReportRecorder } from './tasks/exit-report.controller.js'
import { readScheduleCount } from './lifecycle/schedules.js'

export { EVENTS_PATH }
export { getLockFilePath, readLockFile, removeLockFile } from './runtime/lock-file.js'
export type { DaemonLockFileContent } from './runtime/lock-file.js'
export { isAllowedHost, isAllowedOrigin, authorizeRequest } from './auth/authorize.js'
export { IdleSupervisor, isIdle, GRACE_STARTUP_MS, GRACE_IDLE_MS } from './lifecycle/idle-supervisor.js'
export { readScheduleCount, getScheduleFilePath } from './lifecycle/schedules.js'
export { acquireSingletonLock, classifyExistingLock } from './runtime/singleton.js'
export type { ExitReportRecorder } from './tasks/exit-report.controller.js'
export { isProcessAlive, readProcessStartTime } from './runtime/process-identity.js'

const require_ = createRequire(import.meta.url)

function resolveOwnVersion(): string {
  try {
    return (require_('../package.json') as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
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
  /**
   * 旧 JSONL 通道的会话数与任务数。
   *
   * 空转判定要看的是**整个守护进程**闲不闲，而两扇门各管一半：新通道的 WS 会话
   * 在本包内，旧通道的客户端连接与 worker 在 `@geekgeekrun/pm` 里。由调用方
   * （同时持有两者的那一处）注入，本包因此不必依赖注定要被删除的旧包。
   */
  getLegacyCounts?: () => { sessions: number; tasks: number }
  /** 判定空转后的动作。缺省为关闭服务并以 0 退出进程。 */
  onIdleExit?: (reason: string) => void
  /** 覆盖空转判定的时间参数，仅测试用 */
  idleTimings?: { startupGraceMs?: number; idleGraceMs?: number; tickMs?: number }
  /** 覆盖 WS 心跳间隔，仅测试用 */
  heartbeatIntervalMs?: number
  /**
   * 记录一条退出原因上报，返回是否接受（taskId 不属于当前实例即拒绝）。
   *
   * 由调用方注入：任务表在旧通道那一侧，本包不依赖注定要被删除的旧包
   * （与 `getLegacyCounts` 同一套理由）。
   */
  recordExitReport?: ExitReportRecorder
}

/**
 * 启动守护进程的本地服务端。
 *
 * 绑定 `127.0.0.1:0`——回环是硬约束，随机端口既避开与用户机器上其它服务撞车，
 * 也因为端口占用状态不足以判断「服务是否在运行」（P2 的单例仲裁走锁文件而非端口）。
 *
 * 注意：本函数**不参与守护进程的就绪判定**。fd 3 上的 `DAEMON_READY` 仍由既有
 * JSONL 端点 `listen` 成功时写出——现有拉起方与其测试都在依赖那个时序，本变更
 * 的定位是零行为变更，就绪判定是最不该动的一处。
 */
export async function bootstrapDaemonService(
  options: BootstrapOptions = {}
): Promise<DaemonServiceHandle> {
  const ctx = new DaemonContext({
    token: randomUUID(),
    version: options.version ?? resolveOwnVersion()
  })

  const app: INestApplication = await NestFactory.create(
    AppModule.register(ctx, options.recordExitReport ?? null),
    {
      // 守护进程本身没有终端可看，Nest 的启动横幅只会污染日志
      logger: ['error', 'warn']
    }
  )

  // 渲染层跨域直连：dev 下页面 origin 是 http://localhost:5173，生产是 file://
  // （origin 为 null），fetch 127.0.0.1:<port> 都属跨域——不开 CORS 的话所有
  // 数据页请求都会在 preflight 被 Chromium 拦下，页面只能拿到空数据。
  // 安全性不受影响：daemon 只绑 127.0.0.1，鉴权仍靠 Bearer token。
  app.enableCors({
    origin: '*',
    allowedHeaders: 'Authorization, Content-Type',
    methods: 'GET,POST,OPTIONS'
  })

  await app.listen(0, '127.0.0.1')

  const httpServer = app.getHttpServer() as HttpServer
  const address = httpServer.address() as AddressInfo
  ctx.setPort(address.port)

  const sessions = app.get(SessionRegistry)
  const events = attachEventsServer({
    httpServer,
    sessions,
    ctx,
    heartbeatIntervalMs: options.heartbeatIntervalMs
  })

  // 4.7：把事件通道广播函数注入 UiRequestsService
  const uiRequests = app.get(UiRequestsService)
  uiRequests.setBroadcast(events.broadcast)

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

  const getCounts = (): IdleCounts => {
    const legacy = options.getLegacyCounts?.() ?? { sessions: 0, tasks: 0 }
    return {
      sessions: sessions.size + legacy.sessions,
      tasks: legacy.tasks,
      schedules: readScheduleCount()
    }
  }

  // 先声明后赋值：close() 会引用它，而它的 onExit 又要引用 close()
  let idleSupervisor: IdleSupervisor | null = null
  let closed = false
  const close = async (): Promise<void> => {
    if (closed) {
      return
    }
    closed = true
    idleSupervisor?.stop()
    // 显式摘除：同一进程内多次启停（测试、以及将来的重启路径）会累积监听器
    process.off('exit', onExit)
    removeLockFile(lockFilePath)
    await events.close()
    await app.close()
  }

  idleSupervisor = new IdleSupervisor({
    getCounts,
    keepAlive: options.keepAlive ?? false,
    ...(options.idleTimings ?? {}),
    onExit: (reason) => {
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
