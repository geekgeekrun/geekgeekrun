import { Body, Controller, HttpCode, Inject, NotFoundException, Param, Post } from '@nestjs/common'
import { isRestartable } from '@geekgeekrun/protocol/exit-reasons.mjs'

/**
 * 退出原因上报。
 *
 * 走 HTTP 而不是 WebSocket，因为这里**需要确认送达**：任务要知道「这条说明已经被
 * 记下了」才能安全退出。WS 在本架构里是单向广播，没有 ack。
 *
 * 端点本身不认识任务——它把「这个 taskId 是不是当前实例的」交给注入的记录器判断，
 * 因为任务表在旧通道那一侧（迁移期的现实）。
 */

export type ExitReportRecorder = (report: {
  taskId: string
  code: string
  message?: string
  detail?: Record<string, unknown>
  at: number
}) => boolean

export const EXIT_REPORT_RECORDER = Symbol('EXIT_REPORT_RECORDER')

@Controller('api/tasks')
export class ExitReportController {
  constructor(
    @Inject(EXIT_REPORT_RECORDER) private readonly record: ExitReportRecorder | null
  ) {}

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
    const accepted =
      this.record?.({
        taskId,
        code,
        message: typeof body.message === 'string' ? body.message : undefined,
        detail:
          body.detail && typeof body.detail === 'object' && !Array.isArray(body.detail)
            ? body.detail
            : undefined,
        at: Date.now()
      }) ?? false

    if (!accepted) {
      // 不是当前实例管的任务：明确拒绝，而不是默默收下一条没人会读的记录
      throw new NotFoundException('UNKNOWN_TASK')
    }

    // 顺带把判定结果告诉任务，便于它在日志里说清自己会不会被重启
    return { accepted: true, restartable: isRestartable(code) }
  }
}
