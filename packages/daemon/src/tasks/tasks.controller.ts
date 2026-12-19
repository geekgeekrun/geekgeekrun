import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Param,
  Post
} from '@nestjs/common'
import { TaskManagerService, type StartTaskRequest, type TaskStatusItem } from './task-manager.service.js'
import {
  UnknownWorkerModeError,
  WorkerLaunchUnavailableError,
  resolveKnownWorkerLaunch
} from './known-worker.js'
import { getDataSource } from '../data/data-source.js'
import { saveAndGetCurrentRunRecord } from '../data/queries.js'

@Controller('api/tasks')
export class TasksController {
  private readonly logger = new Logger(TasksController.name)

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
      persistent: body.persistent ?? false,
      trigger: 'ui'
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
  async startKnownTask(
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

    // 与界面链路（run-common.ts）对齐：一次运行必须带 `--run-record-id`。
    //
    // 此前这条路径只拼出 `[...entryArgs, --mode]`，worker 里的 `runRecordId` 恒为
    // null：前置步骤消息带出去的 runRecordId 也是 null，界面据此恢复不出运行态
    // （重新挂载后运行遮罩不再出现），开聊记录也全部落到 0 号运行记录上。
    // 任务已在运行时不能再建记录——否则 Agent 每次重复 start_task 都会留下一条
    // 空运行记录。
    const args = this.taskManager.getTask(body.workerId)
      ? launch.args
      : [...launch.args, `--run-record-id=${(await this.createRunRecordId()) ?? 0}`]

    return this.taskManager.startTask({
      workerId: body.workerId,
      command: launch.command,
      args,
      env: launch.env,
      owner: body.owner,
      persistent: body.persistent ?? false,
      trigger: 'mcp'
    })
  }

  /** 新建一条运行记录；失败时返回 null（任务照常启动，只是不带运行记录）。 */
  private async createRunRecordId(): Promise<number | null> {
    try {
      const record = await saveAndGetCurrentRunRecord(await getDataSource())
      const id = Number(record?.id)
      return Number.isInteger(id) && id > 0 ? id : null
    } catch (err) {
      this.logger.warn(
        `创建运行记录失败，本次任务将不带运行记录：${err instanceof Error ? err.message : String(err)}`
      )
      return null
    }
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

  /**
   * 界面请求「立即结束」当前摸鱼模式。
   *
   * worker 正在摸鱼暂停里按秒轮询下一个端点；这里只放一个标记，真正的提前
   * 退出由 worker 完成——守护进程不能替它跳过 `sleep`。
   */
  @Post(':workerId/sage-time/skip')
  @HttpCode(HttpStatus.OK)
  requestSageTimeSkip(@Param('workerId') workerId: string): { ok: true } {
    if (!this.taskManager.requestSageTimeSkip(workerId)) {
      throw new HttpException(`worker ${workerId} not found`, HttpStatus.NOT_FOUND)
    }
    return { ok: true }
  }

  /** worker 轮询：是否被请求立即结束摸鱼模式（读取即清除） */
  @Get(':workerId/sage-time/skip-requested')
  consumeSageTimeSkip(@Param('workerId') workerId: string): { skipRequested: boolean } {
    return { skipRequested: this.taskManager.consumeSageTimeSkipRequest(workerId) }
  }

  /**
   * worker 启动时取回上一次的运行态。
   *
   * 自动重启时 daemon 会把上一份快照带进新的任务登记（见
   * `TaskManagerService._spawnAndRegister`），worker 据此续上计数与摸鱼倒计时，
   * 而不是从 0 开始。仅内存存在，daemon 重启后失效。
   */
  @Get(':workerId/sage-time/state')
  getSageTimeState(@Param('workerId') workerId: string): { state: unknown } {
    return { state: this.taskManager.getSageTimeState(workerId) }
  }
}
