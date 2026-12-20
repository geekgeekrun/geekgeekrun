import { sleep } from '@geekgeekrun/utils/sleep.mjs'

/** 守护进程刚拉起时 worker 可能比它先就绪；给足重连窗口，但不要无限挂住。 */
export const DAEMON_HANDSHAKE_TIMEOUT_MS = 30_000
export const DAEMON_HANDSHAKE_PING_TIMEOUT_MS = 5_000
export const DAEMON_HANDSHAKE_MAX_DELAY_MS = 2_000

export type DaemonHandshakeDeps = {
  connect: () => Promise<void>
  ping: () => Promise<unknown>
}

type HandshakeOptions = {
  timeoutMs?: number
  initialDelayMs?: number
  maxDelayMs?: number
  now?: () => number
  wait?: (ms: number) => Promise<void>
}

/**
 * 连接守护进程并完成一次 ping。
 *
 * 为什么要重试：守护进程刚启动/刚重启时，worker 可能先于事件通道就绪；
 * 单次 `connectToDaemon()` 失败就让进程静默挂住的话，界面会永远停在
 * 「启动子进程」。这里按指数退避重试，最终失败则抛出，由调用方上报退出原因。
 */
export async function waitForDaemonHandshake(
  deps: DaemonHandshakeDeps,
  {
    timeoutMs = DAEMON_HANDSHAKE_TIMEOUT_MS,
    initialDelayMs = 250,
    maxDelayMs = DAEMON_HANDSHAKE_MAX_DELAY_MS,
    now = Date.now,
    wait = sleep
  }: HandshakeOptions = {}
): Promise<void> {
  const deadline = now() + timeoutMs
  let delay = initialDelayMs
  let lastError: unknown = null

  while (now() < deadline) {
    try {
      await deps.connect()
      await deps.ping()
      return
    } catch (err) {
      lastError = err
      if (now() >= deadline) break
      await wait(delay)
      delay = Math.min(delay * 2, maxDelayMs)
    }
  }

  const detail =
    lastError instanceof Error ? lastError.message : String(lastError ?? '未知错误')
  throw new Error(`守护进程握手超时：${detail}`)
}
