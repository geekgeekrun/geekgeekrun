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

// protocol 是 ESM，动态 import（与 task-manager 里 getProtocol 的做法一致）
let uiModesReady: Promise<any> | null = null
function getUiModes() {
  if (!uiModesReady) {
    uiModesReady = import('@geekgeekrun/protocol/ui-modes.mjs')
  }
  return uiModesReady
}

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
    // 必须校验 mode 是否**已登记**，只判「非空字符串」不够。
    //
    // 界面进程入口的 `switch (runMode)` 有一个 default 分支，它会打开设置主窗。
    // 于是一个拼错的 mode 不会报错，而是悄悄开出一个完全不相干的窗口；
    // 又因为本端点按设计**不设固定超时**（挂起到界面进程结束为止），
    // 调用方会就此永远挂着——违反本端点规范里「MUST NOT 无限挂起」那一条。
    const { isUiAssistantMode, UI_ASSISTANT_MODES } = await getUiModes()
    if (!isUiAssistantMode(body.mode)) {
      throw new HttpException(
        `unknown mode "${body.mode}"; expected one of: ${UI_ASSISTANT_MODES.join(', ')}`,
        HttpStatus.BAD_REQUEST
      )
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
