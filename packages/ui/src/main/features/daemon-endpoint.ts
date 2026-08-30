import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

export interface DaemonEndpointInfo {
  endpoint: string
  token: string
  pid: number | null
  version: string | null
}

/**
 * 读取守护进程锁文件，解析出 endpoint + token。
 *
 * 渲染层**不自己读锁文件**（浏览器里根本没有），由主进程代为读取——
 * 这是 design D2 的核心约束。每次需要发请求时现读一次，
 * 因为守护进程重启后端口和令牌都会变，缓存拿到的是旧值。
 *
 * 返回 null 表示守护进程未启动或锁文件不存在/损坏。
 */
export function readDaemonEndpoint(): DaemonEndpointInfo | null {
  const lockPath = path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
  try {
    const raw = fs.readFileSync(lockPath, 'utf-8')
    const lock = JSON.parse(raw) as {
      port?: unknown
      token?: unknown
      pid?: unknown
      version?: unknown
    }
    if (
      typeof lock.port !== 'number' ||
      lock.port <= 0 ||
      typeof lock.token !== 'string' ||
      lock.token.length < 10
    ) {
      return null
    }
    return {
      endpoint: `http://127.0.0.1:${lock.port}`,
      token: lock.token,
      pid: typeof lock.pid === 'number' ? lock.pid : null,
      version: typeof lock.version === 'string' ? lock.version : null
    }
  } catch {
    return null
  }
}
