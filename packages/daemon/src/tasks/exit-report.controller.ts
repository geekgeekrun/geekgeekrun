import { Body, Controller, HttpCode, Inject, NotFoundException, Param, Post } from '@nestjs/common'
import { isRestartable } from '@geekgeekrun/protocol/exit-reasons.mjs'
import { exitReports, workers } from '../shared/state.js'

/**
 * 退出原因上报。
 *
 * 走 HTTP 而不是 WebSocket，因为这里**需要确认送达**：任务要知道「这条说明已经被
 * 记下了」才能安全退出。WS 在本架构里是单向广播，没有 ack。
 *
 * P8 后直接操作共享 state.exitReports，不再需要外部注入的记录器——worker 表已
 * 完全由本守护进程持有（TaskManagerService），上报端点自己就能判定 taskId
 * 是不是当前实例的。
 */
@Controller('api/tasks')
export class ExitReportController {
  @Post(':taskId/exit-report')
  @HttpCode(200)
  report(
    @Param('taskId') taskId: string,
    @Body() body: { code?: string; message?: string; detail?: Record<string, unknown> }
  ): { accepted: true; restartable: boolean } {
    const code = typeof body?.code === 'string' && body.code !== '' ? body.code : ''
    if (!code) {
      throw new NotFoundException('EXIT_REPORT_CODE_REQUIRED')
    }
    // 任务已不在 worker 表里：不是当前实例管的，明确拒绝
    const owns = [...workers.values()].some((it) => (it as { taskId?: string })?.taskId === taskId)
    if (!owns) {
      throw new NotFoundException('UNKNOWN_TASK')
    }
    exitReports.set(taskId, {
      code,
      message: typeof body.message === 'string' ? body.message : undefined,
      detail:
        body.detail && typeof body.detail === 'object' && !Array.isArray(body.detail)
          ? body.detail
          : undefined,
      at: Date.now()
    } as { code: string; message?: string; detail?: Record<string, unknown>; at: number })

    return { accepted: true, restartable: isRestartable(code) }
  }
}
