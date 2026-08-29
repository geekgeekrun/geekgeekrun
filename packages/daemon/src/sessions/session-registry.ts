import { Injectable } from '@nestjs/common'

/**
 * 会话登记表：一条 WebSocket 连接即一个会话。
 *
 * 本阶段（P1）会话的建立与注销 **MUST NOT 产生任何副作用**——它不启动、不停止、
 * 不影响任何 worker。会话与任务的归属关系属于 P2。
 */
@Injectable()
export class SessionRegistry {
  readonly #sessions = new Set<string>()

  add(sessionId: string): void {
    this.#sessions.add(sessionId)
  }

  remove(sessionId: string): void {
    this.#sessions.delete(sessionId)
  }

  get size(): number {
    return this.#sessions.size
  }

  list(): string[] {
    return [...this.#sessions]
  }
}
