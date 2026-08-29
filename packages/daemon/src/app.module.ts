import { DynamicModule, Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AccessGuard } from './auth/access.guard.js'
import { HealthController } from './health/health.controller.js'
import { SessionRegistry } from './sessions/session-registry.js'
import { SessionsController } from './sessions/sessions.controller.js'
import { DAEMON_CONTEXT, DaemonContext } from './runtime/daemon-context.js'

@Module({})
export class AppModule {
  static register(ctx: DaemonContext): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, SessionsController],
      providers: [
        { provide: DAEMON_CONTEXT, useValue: ctx },
        SessionRegistry,
        // 全局守卫：新增端点自动继承令牌与来源校验，不必逐个记得挂
        { provide: APP_GUARD, useClass: AccessGuard }
      ]
    }
  }
}
