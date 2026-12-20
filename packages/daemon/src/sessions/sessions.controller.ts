import { Controller, Get, Inject } from '@nestjs/common'
import { SessionRegistry } from './session-registry.js'

/**
 * `/api/*` 的路由骨架。本阶段只暴露会话计数——业务端点在 P2/P4 接入，
 * 此处先把「路由 + 全局守卫」这条链路落地并可测。
 */
@Controller('api/sessions')
export class SessionsController {
  constructor(@Inject(SessionRegistry) private readonly sessions: SessionRegistry) {}

  @Get()
  count(): { count: number } {
    return { count: this.sessions.size }
  }
}
