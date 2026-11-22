/**
 * 模拟运行状态上报客户端。
 *
 * 预览服务是独立子进程，状态通过本地 HTTP 传递；服务未启动或请求失败只记录日志，
 * 不能影响 worker 启动与判定。
 */
export function createMockRunStateClient({
  getBaseUrl,
  fetchImpl = fetch,
  logger = console
}: {
  getBaseUrl: () => string | null
  fetchImpl?: typeof fetch
  logger?: Pick<Console, 'warn'>
}) {
  async function post(pathname: string, body: unknown): Promise<boolean> {
    const baseUrl = getBaseUrl()
    if (!baseUrl) return false
    try {
      const response = await fetchImpl(`${baseUrl}${pathname}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
      return response.ok
    } catch (err) {
      logger.warn(
        `[mock-preview] 更新 ${pathname} 失败：${err instanceof Error ? err.message : err}`
      )
      return false
    }
  }

  function setRunning(running: boolean): Promise<boolean> {
    return post('/mock/simulation-state', { running })
  }

  return {
    setRunning,
    /** worker 退出时恢复预览页；守护进程自动重启时保持运行态。 */
    notifyWorkerExited(message?: { restarting?: boolean }): void {
      if (message?.restarting) return
      void setRunning(false)
    }
  }
}
