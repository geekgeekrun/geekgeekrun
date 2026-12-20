import {
  readConfigFile as readConfigFileDirect,
  writeConfigFile as writeConfigFileDirect
} from '@geekgeekrun/geek-auto-start-chat-with-boss/runtime-file-utils.mjs'
import { readDaemonEndpoint } from './daemon-endpoint'

/**
 * 配置读写的统一出口 —— 优先经守护进程，落盘作兜底。
 *
 * 为什么要经守护进程：此前界面进程直接读写 `runtime/config/*.json`，守护进程
 * **观察不到**配置变更。worker 重启或新 worker 启动时可能读到不一致的状态
 * （界面写了一半就崩、或两个进程同时写）。经端点之后，写入是原子的（tmp+rename），
 * 且守护进程会广播 `config-updated`。
 *
 * 为什么保留直接落盘兜底：界面的可用性不该绑死在守护进程上。正常路径上
 * `launchDaemon()` 先于设置窗打开，守护进程总是在的；但它若因故不可达，
 * 用户仍应能改配置——**宁可退化为「守护进程这次没看到」，也不要让保存按钮失效**。
 * 退化时会打日志，不静默。
 */

const TIMEOUT_MS = 3_000

async function daemonFetch(
  path: string,
  init: RequestInit
): Promise<Response | null> {
  const ep = readDaemonEndpoint()
  if (!ep) return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(`${ep.endpoint}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${ep.token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {})
      }
    })
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** 读配置。守护进程不可达时回落到直接读盘。 */
export async function readConfig<T = unknown>(fileName: string): Promise<T> {
  const res = await daemonFetch(`/api/config/${encodeURIComponent(fileName)}`, { method: 'GET' })
  if (res?.ok) {
    const body = (await res.json()) as { data: T }
    if (body.data !== null && body.data !== undefined) {
      return body.data
    }
    // data 为 null 表示守护进程侧没有这个文件——回落读盘，
    // 兼容「文件由模板初始化、尚未经端点写过」的情形
  }
  if (res && !res.ok) {
    console.warn(`[config-store] 读 ${fileName} 经守护进程失败（HTTP ${res.status}），回落读盘`)
  }
  return readConfigFileDirect(fileName) as T
}

/** 写配置。守护进程不可达时回落到直接落盘，并打日志。 */
export async function writeConfig(fileName: string, content: unknown): Promise<void> {
  const res = await daemonFetch(`/api/config/${encodeURIComponent(fileName)}`, {
    method: 'PUT',
    body: JSON.stringify({ data: content })
  })
  if (res?.ok) return

  if (res) {
    console.warn(`[config-store] 写 ${fileName} 经守护进程失败（HTTP ${res.status}），回落落盘`)
  } else {
    console.warn(`[config-store] 守护进程不可达，${fileName} 回落为直接落盘`)
  }
  await writeConfigFileDirect(fileName, content)
}
