import {
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Req
} from '@nestjs/common'
import { UiRequestsService } from './ui-requests.service.js'

/**
 * UI 请求控制器——worker 侧通过这个端点让 daemon 代为派生 Electron UI 进程。
 *
 * 为什么走 HTTP 而不是 WebSocket：
 * - 需要请求-响应语义：worker 要知道「用户点了 OK / 窗口被强杀」
 * - 需要请求级别的 abort 信号：HTTP 客户端断开时 NestJS 会自动触发 AbortSignal
 * - WebSocket 是单向广播通道，没有 per-request 的 ack 与 abort
 *
 * 请求**不设固定超时**——由双向孤儿处置收敛：
 * - UI 进程先退出 → HTTP 响应正常返回
 * - HTTP 客户端先断开 → AbortSignal 触发，daemon kill 子进程并 reject
 */

interface UiRequestBody {
  /** 界面模式，对应 Electron 主进程 --mode 分支（如 'messageBox'） */
  mode: string
  /** 传给 UI 进程的参数对象（可选） */
  params?: Record<string, unknown>
  /** owner taskId（可选，用于 P2 归属清理） */
  ownerTaskId?: string
}

@Controller('api/ui-requests')
export class UiRequestsController {
  constructor(private readonly uiRequests: UiRequestsService) {}

  @Post()
  @HttpCode(200)
  async requestUi(
    @Body() body: UiRequestBody,
    @Req() req: any
  ): Promise<{ ok: true; exitCode: number | null; signal: string | null }> {
    if (!body.mode || typeof body.mode !== 'string') {
      throw new HttpException('mode is required', HttpStatus.BAD_REQUEST)
    }

    // 从 Node.js http.IncomingMessage 拿 abort 信号
    // NestJS 的 @Req() 可能是 Express 或 Fastify 的包装，cast 到 any 以访问底层事件
    const abortController = new AbortController()
    const onClose = () => {
      if (!abortController.signal.aborted) {
        abortController.abort()
      }
    }
    req.once?.('close', onClose) ?? req.on?.('close', onClose)

    try {
      const result = await this.uiRequests.spawnUiAndWait(
        {
          mode: body.mode,
          params: body.params,
          ownerTaskId: body.ownerTaskId
        },
        abortController.signal
      )
      return {
        ok: true,
        exitCode: result.exitCode,
        signal: result.signal
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message.includes('aborted')) {
        // 499 Client Closed Request（非标准但常用）
        throw new HttpException('Request aborted by client disconnect', 499)
      }
      throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR)
    } finally {
      req.removeListener?.('close', onClose) ?? req.off?.('close', onClose)
    }
  }
}
