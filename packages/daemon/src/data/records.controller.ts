import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query
} from '@nestjs/common'
import { getDataSource } from './data-source.js'
import {
  getJobHistoryByEncryptId,
  isRecordQueryName,
  queryRecords,
  saveAndGetCurrentRunRecord
} from './queries.js'
import {
  saveJobInfoFromRecommendPage,
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord,
  saveAiMatchRecord,
  saveChatMessageRecord,
  saveGptCompletionRequestRecord,
  saveJobHireStatusRecord,
  getNotSuitMarkRecordsInLastSomeDays,
  getChatStartupRecordsInLastSomeDays,
  getBossIdsByJobIds,
  getJobHireStatusRecord,
  saveUserInfo
} from './persistence-write.service.js'
import type { ChatMessageRecord } from '../entities/ChatMessageRecord.js'
import type { LlmModelUsageRecord } from '../entities/LlmModelUsageRecord.js'
import type { JobHireStatusRecord } from '../entities/JobHireStatusRecord.js'

/** `?pageNo=2` 到手是字符串；非法值按缺省处理，与旧实现的 `pageNo || 1` 等价 */
function toPositiveInt(value: unknown): number | undefined {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

/**
 * 写入端点的入参形状。
 *
 * 此前这些端点一律是 `@Body() body: any`：畸形请求体会一路穿到 TypeORM 才炸，
 * 报 500 而不是 400，且错误信息毫无指向。
 *
 * **为什么不用 class-validator + ValidationPipe**：那需要新增两个运行期依赖，
 * 而这些端点收的是 BOSS 站点的深层嵌套原始载荷（`_jobInfo` 里套
 * bossInfo / brandComInfo / jobInfo）——要么写一棵巨大的 DTO 树，
 * 要么写得很松而实际不校验任何东西。这里真正需要的校验是浅层的：
 * 顶层必填字段在不在、类型对不对。用显式守卫更合身，也不引入依赖。
 *
 * 字段白名单（防止请求体里的多余键落到实体上）由 service 层负责，
 * 见 `persistence-write.service.ts`。
 */
interface JobInfoPayload {
  _jobInfo: unknown
}
interface RecordContext {
  encryptUserId?: string
}

/** 取一个必须存在的对象字段；缺失或类型不对时以 400 拒绝，而不是让它穿到 ORM */
function requireObject<T>(value: unknown, field: string): T {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestException(`\`${field}\` 必须是对象`)
  }
  return value as T
}

/** 取一个必须存在的数组字段 */
function requireArray<T>(value: unknown, field: string): T[] {
  if (!Array.isArray(value)) {
    throw new BadRequestException(`\`${field}\` 必须是数组`)
  }
  return value as T[]
}

@Controller('api/records')
export class RecordsController {
  // ---- 已有读端点 ----
  @Get('job-history/:encryptJobId')
  async jobHistory(@Param('encryptJobId') encryptJobId: string) {
    return getJobHistoryByEncryptId(await getDataSource(), encryptJobId)
  }

  @Post('run-record')
  async createRunRecord() {
    return saveAndGetCurrentRunRecord(await getDataSource())
  }

  // ---- P9 新增：sqlite-plugin 查询函数对应的 GET 端点 ----
  // 必须放在 `:name` 通配符之前，否则会被匹配成未知 query name
  @Get('not-suit/recent')
  async notSuitRecent(@Query('days') days?: string) {
    return getNotSuitMarkRecordsInLastSomeDays(Number.parseInt(days ?? '0', 10) || 0)
  }

  @Get('chat-startup/recent')
  async chatStartupRecent(@Query('days') days?: string) {
    return getChatStartupRecordsInLastSomeDays(Number.parseInt(days ?? '0', 10) || 0)
  }

  @Get('boss-ids')
  async bossIdsByJobIds(@Query('jobIds') jobIds?: string) {
    const ids = jobIds ? JSON.parse(jobIds) as string[] : []
    return getBossIdsByJobIds(ids)
  }

  @Get('hire-status/:encryptJobId')
  async hireStatus(@Param('encryptJobId') encryptJobId: string) {
    return getJobHireStatusRecord(encryptJobId)
  }

  @Get(':name')
  async list(
    @Param('name') name: string,
    @Query('pageNo') pageNo?: string,
    @Query('pageSize') pageSize?: string
  ) {
    if (!isRecordQueryName(name)) {
      throw new NotFoundException(`UNKNOWN_RECORD_QUERY: ${name}`)
    }
    return queryRecords(await getDataSource(), name, {
      pageNo: toPositiveInt(pageNo),
      pageSize: toPositiveInt(pageSize)
    })
  }

  // ---- 新增写入端点（sqlite-plugin 端点化）----
  /** body: `{ _jobInfo: { bossInfo, brandComInfo, jobInfo } }` */
  @Post('jobs')
  async saveJobs(@Body() body: JobInfoPayload): Promise<{ ok: true }> {
    await saveJobInfoFromRecommendPage(requireObject(body?._jobInfo, '_jobInfo'))
    return { ok: true }
  }

  /** body: `{ _jobInfo, ctx: { encryptUserId }, opts: { autoStartupChatRecordId, chatStartupFrom, jobSource } }` */
  @Post('chat-startup')
  async saveChatStartup(
    @Body() body: JobInfoPayload & { ctx?: RecordContext; opts?: Record<string, unknown> }
  ): Promise<{ ok: true }> {
    await saveChatStartupRecord(
      requireObject(body?._jobInfo, '_jobInfo'),
      (body?.ctx ?? {}) as { encryptUserId: string },
      body?.opts ?? {}
    )
    return { ok: true }
  }

  /** body: `{ _jobInfo, ctx: { encryptUserId }, opts: { autoStartupChatRecordId, markFrom, markReason, extInfo, markOp, jobSource } }` */
  @Post('not-suit')
  async saveNotSuit(
    @Body() body: JobInfoPayload & { ctx?: RecordContext; opts?: Record<string, unknown> }
  ): Promise<{ ok: true }> {
    await saveMarkAsNotSuitRecord(
      requireObject(body?._jobInfo, '_jobInfo'),
      (body?.ctx ?? {}) as { encryptUserId: string },
      body?.opts ?? {}
    )
    return { ok: true }
  }

  /** body: `{ record: { encryptJobId, matchScore, explain?, reason?, thinkingContent? } }` */
  @Post('ai-match')
  async saveAiMatch(
    @Body() body: { record?: unknown }
  ): Promise<{ ok: true; id: number }> {
    const record = requireObject<Record<string, unknown>>(body?.record, 'record')
    if (typeof record.encryptJobId !== 'string' || !record.encryptJobId.trim()) {
      throw new BadRequestException('`record.encryptJobId` 必须是非空字符串')
    }
    const saved = await saveAiMatchRecord(record)
    return { ok: true, id: saved.id }
  }

  @Post('user-info')
  async saveUser(
    @Body() body: { userInfo?: { encryptUserId?: string; name?: string } }
  ): Promise<{ ok: true }> {
    await saveUserInfo(requireObject(body?.userInfo, 'userInfo'))
    return { ok: true }
  }

  @Post('chat-messages')
  async saveChatMessages(@Body() body: { records?: unknown }): Promise<{ ok: true }> {
    await saveChatMessageRecord(requireArray<ChatMessageRecord>(body?.records, 'records'))
    return { ok: true }
  }

  @Post('llm-usage')
  async saveLlmUsage(@Body() body: { records?: unknown }): Promise<{ ok: true }> {
    await saveGptCompletionRequestRecord(requireArray<LlmModelUsageRecord>(body?.records, 'records'))
    return { ok: true }
  }

  @Post('hire-status')
  async saveHireStatus(@Body() body: { record?: unknown }): Promise<{ ok: true }> {
    await saveJobHireStatusRecord(requireObject<JobHireStatusRecord>(body?.record, 'record'))
    return { ok: true }
  }
}
