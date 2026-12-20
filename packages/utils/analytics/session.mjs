import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { getRuntimeFolderPath } from '../runtime-dir.mjs'

export const ANALYTICS_SESSION_TTL_MS = 30 * 60 * 1000

export function getSessionFilePath(runtimeDir = getRuntimeFolderPath()) {
  return path.join(runtimeDir, 'run', 'analytics-session.json')
}

export function getFirstLaunchFlagPath(runtimeDir = getRuntimeFolderPath()) {
  return path.join(runtimeDir, 'storage', 'analytics-first-launch-flag')
}

function atomicWrite(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  fs.writeFileSync(tmp, content)
  fs.renameSync(tmp, filePath)
}

function readSessionFile(filePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    if (
      parsed &&
      typeof parsed.session_id === 'string' &&
      parsed.session_id.trim() &&
      typeof parsed.last_active_at === 'number' &&
      Number.isFinite(parsed.last_active_at)
    ) {
      return parsed
    }
  } catch {
    // 文件缺失或损坏按不存在处理
  }
  return null
}

/**
 * 读取/创建跨进程共享会话。
 * 返回 created=true 仅表示当前进程确认自己创建/替换了新会话（调用方据此上报 app_session_started）。
 */
export function getOrCreateSession({
  runtimeDir = getRuntimeFolderPath(),
  now = () => Date.now(),
  ttlMs = ANALYTICS_SESSION_TTL_MS
} = {}) {
  const filePath = getSessionFilePath(runtimeDir)
  const current = now()
  try {
    const existing = readSessionFile(filePath)
    if (existing && current - existing.last_active_at <= ttlMs) {
      try {
        atomicWrite(
          filePath,
          JSON.stringify({ session_id: existing.session_id, last_active_at: current })
        )
      } catch {
        // 更新活跃时间失败不影响继续使用现有会话
      }
      return { session_id: existing.session_id, created: false }
    }
    const sessionId = randomUUID()
    atomicWrite(filePath, JSON.stringify({ session_id: sessionId, last_active_at: current }))
    const readBack = readSessionFile(filePath)
    if (readBack) {
      return { session_id: readBack.session_id, created: readBack.session_id === sessionId }
    }
    return { session_id: sessionId, created: true }
  } catch {
    return { session_id: randomUUID(), created: false }
  }
}

/**
 * 首次启动标记：不存在时写入首次运行版本并返回 is_first_launch=true。
 */
export function getFirstLaunchInfo({
  runtimeDir = getRuntimeFolderPath(),
  appVersion = '0.0.0'
} = {}) {
  const flagPath = getFirstLaunchFlagPath(runtimeDir)
  try {
    fs.mkdirSync(path.dirname(flagPath), { recursive: true })
    try {
      fs.writeFileSync(flagPath, String(appVersion), { flag: 'wx' })
      return { is_first_launch: true, first_seen_version: String(appVersion) }
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err
    }
    const existing = fs.readFileSync(flagPath, 'utf-8').trim()
    return {
      is_first_launch: false,
      first_seen_version: existing || String(appVersion)
    }
  } catch {
    return { is_first_launch: false, first_seen_version: String(appVersion) }
  }
}

export const __test__ = { atomicWrite, readSessionFile }
