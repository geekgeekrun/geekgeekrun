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

  /**
   * 本地记录「模拟运行是否在跑」。不能只看预览服务是否可达：模拟运行的
   * worker 与真实开聊共用同一个 workerId，只有启动方知道这次是哪一种运行。
   */
  let running = false

  function setRunning(next: boolean): Promise<boolean> {
    running = next
    return post('/mock/simulation-state', { running: next })
  }

  return {
    setRunning,
    isRunning(): boolean {
      return running
    },
    /** worker 退出时恢复预览页；守护进程自动重启时保持运行态。 */
    notifyWorkerExited(message?: { restarting?: boolean }): void {
      if (message?.restarting) return
      void setRunning(false)
    }
  }
}
