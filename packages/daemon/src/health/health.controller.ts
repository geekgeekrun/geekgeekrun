import { Controller, Get, Inject } from '@nestjs/common'
import { Public } from '../auth/public.decorator.js'
import { DAEMON_CONTEXT, DaemonContext } from '../runtime/daemon-context.js'

/**
 * 健康检查。
 *
 * 免令牌：拉起方需要在拿到令牌之前就能判断「是不是已经有一个活着的实例」
 * （P2 单例仲裁的探活基础）。代价是任何本机进程都能探到它的存在，因此响应
 * **必须收窄**——不回令牌、不回任务列表、不回配置。
 *
 * 「能探到有个服务在」与「能读到用户数据」之间的差距，就是这条约束的全部价值。
 */
@Controller('healthz')
export class HealthController {
  constructor(@Inject(DAEMON_CONTEXT) private readonly ctx: DaemonContext) {}

  @Public()
  @Get()
  health(): { ok: true; pid: number; version: string; uptimeMs: number } {
    return {
      ok: true,
      pid: process.pid,
      version: this.ctx.version,
      uptimeMs: this.ctx.uptimeMs
    }
  }
}
