import fs from 'node:fs'
import path from 'node:path'
import { getRuntimeFolderPath } from '@geekgeekrun/utils/runtime-dir.mjs'

/**
 * 锁文件 —— 客户端发现服务地址与令牌的唯一途径。
 *
 * 本阶段（P1）它**只承担发布职责**：写入与删除。基于它的单例仲裁（抢锁、探活、
 * 接管陈旧锁、进程号复用的交叉核验）属于 P2——在此提前引入会改变守护进程的
 * 启动与退出行为，与本变更「零行为变更」的定位冲突。
 *
 * 它承载令牌，因此是**凭据文件**而非配置文件：必须 0600。
 */
export interface DaemonLockFileContent {
  pid: number
  port: number
  token: string
  /** 毫秒时间戳。P2 用它与进程号交叉核验，识别 PID 复用 */
  startedAt: number
  version: string
}

export function getLockFilePath(): string {
  return path.join(getRuntimeFolderPath(), 'run', 'daemon.lock')
}

export function writeLockFile(content: DaemonLockFileContent, lockFilePath = getLockFilePath()): void {
  fs.mkdirSync(path.dirname(lockFilePath), { recursive: true })
  // 先删再建：`writeFileSync` 的 mode 对已存在的文件不生效，直接写会留下旧权限
  try {
    fs.unlinkSync(lockFilePath)
  } catch {
    // 不存在即可
  }
  const fd = fs.openSync(lockFilePath, 'w', 0o600)
  try {
    fs.writeFileSync(fd, JSON.stringify(content, null, 2))
  } finally {
    fs.closeSync(fd)
  }
  // openSync 的 mode 受 umask 影响，显式收紧一次
  fs.chmodSync(lockFilePath, 0o600)
}

export function readLockFile(lockFilePath = getLockFilePath()): DaemonLockFileContent | null {
  try {
    return JSON.parse(fs.readFileSync(lockFilePath, 'utf-8')) as DaemonLockFileContent
  } catch {
    return null
  }
}

export function removeLockFile(lockFilePath = getLockFilePath()): void {
  try {
    fs.unlinkSync(lockFilePath)
  } catch {
    // 已不存在即可
  }
}
