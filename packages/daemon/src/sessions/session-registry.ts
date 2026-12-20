import { Injectable } from '@nestjs/common'

/**
 * 会话登记表：一条 WebSocket 连接即一个会话。
 *
 * 会话同时是**归属主体**：会话消失时，归属于它的 task 会被回收（见
 * `events-server` 的 `forget()` → `onSessionGone` → `TaskManagerService
 * .stopTasksOwnedBy`）。登记表本身仍只管「有哪些会话」，回收动作在外面做——
 * 它不该知道「任务」这件事。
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
