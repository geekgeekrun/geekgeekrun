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
import { DaemonContext } from './runtime/daemon-context.js'
import {
  getLockFilePath,
  removeLockFile,
  writeLockFile,
  type DaemonLockFileContent
} from './runtime/lock-file.js'

export { EVENTS_PATH }
export { getLockFilePath, readLockFile, removeLockFile } from './runtime/lock-file.js'
export type { DaemonLockFileContent } from './runtime/lock-file.js'
export { isAllowedHost, isAllowedOrigin, authorizeRequest } from './auth/authorize.js'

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
  broadcast(message: unknown): void
  close(): Promise<void>
}

export interface BootstrapOptions {
  /** 覆盖写进锁文件的版本号；缺省取本包 package.json */
  version?: string
  /** 覆盖锁文件路径，仅测试用 */
  lockFilePath?: string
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

  const app: INestApplication = await NestFactory.create(AppModule.register(ctx), {
    // 守护进程本身没有终端可看，Nest 的启动横幅只会污染日志
    logger: ['error', 'warn']
  })

  await app.listen(0, '127.0.0.1')

  const httpServer = app.getHttpServer() as HttpServer
  const address = httpServer.address() as AddressInfo
  ctx.setPort(address.port)

  const sessions = app.get(SessionRegistry)
  const events = attachEventsServer({ httpServer, sessions, ctx })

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

  let closed = false
  const close = async (): Promise<void> => {
    if (closed) {
      return
    }
    closed = true
    // 显式摘除：同一进程内多次启停（测试、以及将来的重启路径）会累积监听器
    process.off('exit', onExit)
    removeLockFile(lockFilePath)
    await events.close()
    await app.close()
  }

  return {
    port: ctx.port,
    token: ctx.token,
    lockFilePath,
    sessionCount: () => sessions.size,
    broadcast: events.broadcast,
    close
  }
}
