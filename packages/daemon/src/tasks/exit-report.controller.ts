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
    // **首次上报为准。** 一个任务从被要求退出到真正退出，中间可能有两方先后给出结论：
    // 守护进程自己（如判定失去响应而回收，先写下 TASK_UNRESPONSIVE），以及任务进程
    // （被终止时上报「被外部终止」）。后者是前者的**后果**，不是原因——
    // 后到的覆盖先到的，守护进程的结论就会被任务一句「我被终止了」抹掉。
    //
    // 仍然确认受理：任务要靠确认才知道可以退出。回给它的是**生效**结论的可重启性。
    const existing = exitReports.get(taskId)
    if (existing) {
      return { accepted: true, restartable: isRestartable(existing.code) }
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
