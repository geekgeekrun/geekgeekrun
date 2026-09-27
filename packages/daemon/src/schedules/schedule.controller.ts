import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put
} from '@nestjs/common'
import { ScheduleService } from './schedule.service.js'
import type { Schedule } from '../lifecycle/schedules.js'

/** `/api/schedules` —— 定时任务的增删改查与手动触发 */
@Controller('api/schedules')
export class ScheduleController {
  constructor(@Inject(ScheduleService) private readonly schedules: ScheduleService) {}

  @Get()
  list(): { schedules: Schedule[] } {
    return { schedules: this.schedules.list() }
  }

  @Get(':id')
  get(@Param('id') id: string): Schedule {
    const found = this.schedules.get(id)
    if (!found) throw new NotFoundException(`schedule "${id}" not found`)
    return found
  }

  @Post()
  create(@Body() body: Partial<Schedule> & { id?: string }): Schedule {
    if (!body?.id) throw new BadRequestException('id is required')
    if (!body.taskName) throw new BadRequestException('taskName is required')
    if (body.intervalMinutes !== undefined && !(body.intervalMinutes > 0)) {
      throw new BadRequestException('intervalMinutes must be > 0')
    }
    return this.schedules.upsert(body.id, body)
  }

  @Put(':id')
  update(@Param('id') id: string, @Body() body: Partial<Schedule>): Schedule {
    if (body?.intervalMinutes !== undefined && !(body.intervalMinutes > 0)) {
      throw new BadRequestException('intervalMinutes must be > 0')
    }
    return this.schedules.upsert(id, body)
  }

  @Delete(':id')
  remove(@Param('id') id: string): { deleted: boolean } {
    return { deleted: this.schedules.remove(id) }
  }

  @Post(':id/run-now')
  async runNow(@Param('id') id: string): Promise<{ ok: boolean; reason?: string }> {
    const result = await this.schedules.runNow(id)
    if (!result.ok) throw new NotFoundException(result.reason)
    return result
  }
}
