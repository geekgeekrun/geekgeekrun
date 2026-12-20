/**
 * 一个守护进程实例的运行态：令牌与端口。
 *
 * 令牌在进程启动时生成、一个进程生命周期内固定，MUST NOT 跨进程复用。
 * 端口由操作系统分配（绑定 0），故只能在 listen 成功之后回填。
 */
export class DaemonContext {
  readonly token: string
  readonly startedAt: number
  readonly version: string
  #port: number | null = null

  constructor(params: { token: string; version: string; startedAt?: number }) {
    this.token = params.token
    this.version = params.version
    this.startedAt = params.startedAt ?? Date.now()
  }

  get port(): number {
    if (this.#port === null) {
      throw new Error('[daemon] 端口尚未确定：只能在 listen 成功之后读取')
    }
    return this.#port
  }

  setPort(port: number): void {
    this.#port = port
  }

  get uptimeMs(): number {
    return Date.now() - this.startedAt
  }
}

export const DAEMON_CONTEXT = Symbol('DAEMON_CONTEXT')
