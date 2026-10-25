import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  Post
} from '@nestjs/common'
import { TaskManagerService, type StartTaskRequest, type TaskStatusItem } from './task-manager.service.js'
import {
  UnknownWorkerModeError,
  WorkerLaunchUnavailableError,
  resolveKnownWorkerLaunch
} from './known-worker.js'

@Controller('api/tasks')
export class TasksController {
  constructor(private readonly taskManager: TaskManagerService) {}

  /** 启动一个 worker 任务 */
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  startTask(@Body() body: StartTaskRequest) {
    if (!body.workerId || typeof body.workerId !== 'string') {
      throw new HttpException('workerId is required', HttpStatus.BAD_REQUEST)
    }
    if (!body.command || typeof body.command !== 'string') {
      throw new HttpException('command is required', HttpStatus.BAD_REQUEST)
    }
    if (!Array.isArray(body.args)) {
      throw new HttpException('args must be an array', HttpStatus.BAD_REQUEST)
    }
    return this.taskManager.startTask({
      workerId: body.workerId,
      command: body.command,
      args: body.args,
      env: body.env,
      owner: body.owner,
      persistent: body.persistent ?? false
    })
  }

  /**
   * 按 worker 名启动**已知任务**（MCP 专用）。
   *
   * 与 `POST /api/tasks` 的区别：调用方不提供 command/args，只提供 workerId。
   * 这不是「多一个方便端点」，而是安全边界——MCP 面向 Agent，规范禁止它拿到
   * 任意命令执行能力；命令与入口参数由守护进程按界面链路同一套约定拼出来。
   */
  @Post('known')
  @HttpCode(HttpStatus.ACCEPTED)
  startKnownTask(
    @Body() body: { workerId?: string; owner?: string; persistent?: boolean }
  ) {
    if (!body || typeof body.workerId !== 'string' || body.workerId.length === 0) {
      throw new HttpException('workerId is required', HttpStatus.BAD_REQUEST)
    }

    let launch
    try {
      launch = resolveKnownWorkerLaunch(body.workerId)
    } catch (err) {
      if (err instanceof UnknownWorkerModeError) {
        throw new HttpException(err.message, HttpStatus.BAD_REQUEST)
      }
      if (err instanceof WorkerLaunchUnavailableError) {
        throw new HttpException(err.message, HttpStatus.CONFLICT)
      }
      throw err
    }

    return this.taskManager.startTask({
      workerId: body.workerId,
      command: launch.command,
      args: launch.args,
      env: launch.env,
      owner: body.owner,
      persistent: body.persistent ?? false
    })
  }

  /** 停止一个运行中的 worker */
  @Post(':workerId/stop')
  @HttpCode(HttpStatus.OK)
  stopTask(@Param('workerId') workerId: string) {
    const result = this.taskManager.stopTask(workerId)
    return result
  }

  /** 列出所有运行中的 worker 及其状态 */
  @Get()
  listTasks(): { workers: TaskStatusItem[] } {
    return { workers: this.taskManager.listTasks() }
  }

  /** 查询单个 worker 的状态（含截图） */
  @Get(':workerId')
  getTask(@Param('workerId') workerId: string): TaskStatusItem | { error: string } {
    const item = this.taskManager.getTask(workerId)
    if (!item) {
      throw new HttpException(`worker ${workerId} not found`, HttpStatus.NOT_FOUND)
    }
    return item
  }

  /**
   * 任务心跳。
   *
   * 守护进程此前**没有任何任务存活性判定**——只要进程还在就一直算 running。
   * 休眠后 worker 卡在 Puppeteer 超时却不退出时，它会长期占住任务名。
   */
  @Post(':workerId/heartbeat')
  @HttpCode(HttpStatus.ACCEPTED)
  postHeartbeat(@Param('workerId') workerId: string): { accepted: boolean } {
    return { accepted: this.taskManager.recordHeartbeat(workerId) }
  }

  /** worker 推送最新页面截图 */
  @Post(':workerId/screenshot')
  @HttpCode(HttpStatus.ACCEPTED)
  postScreenshot(
    @Param('workerId') workerId: string,
    @Body() body: { screenshot?: string }
  ): { ok: true } | { ok: false; error: string } {
    if (!body.screenshot || typeof body.screenshot !== 'string') {
      throw new HttpException('screenshot is required', HttpStatus.BAD_REQUEST)
    }
    const accepted = this.taskManager.cacheScreenshot(workerId, body.screenshot)
    if (!accepted) {
      throw new HttpException(`worker ${workerId} not found`, HttpStatus.NOT_FOUND)
    }
    return { ok: true }
  }

  /** worker 转发 GUI 消息（前置检查步骤状态等） */
  @Post(':workerId/gui-message')
  @HttpCode(HttpStatus.ACCEPTED)
  postGuiMessage(
    @Param('workerId') workerId: string,
    @Body() body: { data?: unknown }
  ): { ok: true } | { ok: false; error: string } {
    if (body.data === undefined) {
      throw new HttpException('data is required', HttpStatus.BAD_REQUEST)
    }
    const accepted = this.taskManager.relayGuiMessage(workerId, body.data)
    if (!accepted) {
      throw new HttpException(`worker ${workerId} not found`, HttpStatus.NOT_FOUND)
    }
    return { ok: true }
  }

  /** worker 协作式退出询问 */
  @Get(':workerId/check-should-exit')
  checkShouldExit(@Param('workerId') workerId: string): { shouldExit: boolean } {
    return { shouldExit: this.taskManager.checkShouldExit(workerId) }
  }
}
