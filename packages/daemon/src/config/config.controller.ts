import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put
} from '@nestjs/common'
import {
  ConfigService,
  InvalidConfigJsonError,
  InvalidConfigNameError,
  type ConfigListItem,
  type ConfigReadResult
} from './config.service.js'

/**
 * `/api/config` —— 配置文件的 REST 出口。
 *
 * 写操作后广播 `config-updated`，让界面与 worker 能感知变更。
 * 广播函数由 `index.ts` 在装配时注入（与 TaskManagerService / UiRequestsService 一致），
 * 本控制器不直接依赖事件通道。
 */
@Controller('api/config')
export class ConfigController {
  private broadcast: (msg: unknown) => void = () => {}

  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  setBroadcast(fn: (msg: unknown) => void): void {
    this.broadcast = fn
  }

  @Get()
  list(): { files: ConfigListItem[] } {
    return { files: this.config.list() }
  }

  @Get(':name')
  get(@Param('name') name: string): ConfigReadResult {
    try {
      return this.config.get(name)
    } catch (err) {
      throw toHttp(err)
    }
  }

  @Put(':name')
  set(@Param('name') name: string, @Body() body: { data?: unknown }): { mtime: number } {
    if (!body || !('data' in body)) {
      throw new BadRequestException('body must be { data: ... }')
    }
    try {
      const result = this.config.set(name, body.data)
      this.broadcast({ type: 'config-updated', name, mtime: result.mtime })
      return result
    } catch (err) {
      throw toHttp(err)
    }
  }
}

/** 两类可预期的失败都转 400——它们都是「调用方传错了」，不是服务端故障 */
function toHttp(err: unknown): Error {
  if (err instanceof InvalidConfigNameError || err instanceof InvalidConfigJsonError) {
    return new BadRequestException(err.message)
  }
  return err instanceof Error ? err : new Error(String(err))
}
