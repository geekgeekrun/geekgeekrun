import { DynamicModule, Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AccessGuard } from './auth/access.guard.js'
import { HealthController } from './health/health.controller.js'
import { SessionRegistry } from './sessions/session-registry.js'
import { SessionsController } from './sessions/sessions.controller.js'
import { RecordsController } from './data/records.controller.js'
import { FilterLibraryController } from './data/filter-library.controller.js'
import { AiFilterVerificationCacheController } from './data/ai-filter-verification-cache.controller.js'
import { PreviewController } from './data/preview.controller.js'
import { ConfigController } from './config/config.controller.js'
import { StartupStateController } from './startup/startup-state.controller.js'
import { FilterConfigureController } from './filters/filter-configure.controller.js'
import { ScheduleController } from './schedules/schedule.controller.js'
import { ScheduleService } from './schedules/schedule.service.js'
import { ConfigService } from './config/config.service.js'
import { ExitReportController } from './tasks/exit-report.controller.js'
import { DAEMON_CONTEXT, DaemonContext } from './runtime/daemon-context.js'
import { UiRequestsController } from './ui/ui-requests.controller.js'
import { RuntimesController } from './runtime/runtimes.controller.js'
import { TasksController } from './tasks/tasks.controller.js'
import { TaskManagerService } from './tasks/task-manager.service.js'
import { UiRequestsService } from './ui/ui-requests.service.js'
import { SkillsController } from './skills/skills.controller.js'
import { ResumesController } from './resumes/resumes.controller.js'

@Module({})
export class AppModule {
  static register(ctx: DaemonContext): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, SessionsController, ExitReportController, RecordsController, FilterLibraryController, AiFilterVerificationCacheController, PreviewController, ConfigController, StartupStateController, FilterConfigureController, ScheduleController, UiRequestsController, RuntimesController, TasksController, SkillsController, ResumesController],
      providers: [
        ConfigService,
        ScheduleService,
        { provide: DAEMON_CONTEXT, useValue: ctx },
        SessionRegistry,
        TaskManagerService,
        UiRequestsService,
        // 全局守卫：新增端点自动继承令牌与来源校验，不必逐个记得挂
        { provide: APP_GUARD, useClass: AccessGuard }
      ]
    }
  }
}
