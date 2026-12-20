import { createDaemonClient, type DaemonClient } from '@geekgeekrun/client-sdk'

/**
 * 取一个「现读锁文件」的守护进程客户端。
 *
 * 端点在守护进程重启后会变，所以这里**不做任何缓存**——每次调用都经主进程
 * IPC 现读锁文件（design D2：渲染层不直接读锁文件，浏览器里根本没有）。
 * 守护进程未启动时 getDaemonEndpoint 返回 null，此处抛错交由调用方的
 * 既有 catch 路径处理（清空数据 + 埋点上报）。
 */
export async function getDaemonClient(): Promise<DaemonClient> {
  const info = await window.api.getDaemonEndpoint()
  if (!info) {
    throw new Error('守护进程未启动，暂时无法查询数据')
  }
  return createDaemonClient({ endpoint: info.endpoint, token: info.token })
}
