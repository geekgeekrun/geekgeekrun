import { Body, Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common'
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
  @Post('jobs')
  async saveJobs(@Body() body: any): Promise<{ ok: true }> {
    // body: { _jobInfo: { bossInfo, brandComInfo, jobInfo } }
    await saveJobInfoFromRecommendPage(body._jobInfo)
    return { ok: true }
  }

  @Post('chat-startup')
  async saveChatStartup(@Body() body: any): Promise<{ ok: true }> {
    // body: { _jobInfo, ctx: { encryptUserId }, opts: { autoStartupChatRecordId, chatStartupFrom, jobSource } }
    await saveChatStartupRecord(body._jobInfo, body.ctx ?? {}, body.opts ?? {})
    return { ok: true }
  }

  @Post('not-suit')
  async saveNotSuit(@Body() body: any): Promise<{ ok: true }> {
    // body: { _jobInfo, ctx: { encryptUserId }, opts: { autoStartupChatRecordId, markFrom, markReason, extInfo, markOp, jobSource } }
    await saveMarkAsNotSuitRecord(body._jobInfo, body.ctx ?? {}, body.opts ?? {})
    return { ok: true }
  }

  @Post('user-info')
  async saveUser(@Body() body: { userInfo: { encryptUserId?: string; name?: string } }): Promise<{ ok: true }> {
    await saveUserInfo(body?.userInfo ?? {})
    return { ok: true }
  }

  @Post('chat-messages')
  async saveChatMessages(@Body() body: { records: ChatMessageRecord[] }): Promise<{ ok: true }> {
    await saveChatMessageRecord(body.records ?? [])
    return { ok: true }
  }

  @Post('llm-usage')
  async saveLlmUsage(@Body() body: { records: LlmModelUsageRecord[] }): Promise<{ ok: true }> {
    await saveGptCompletionRequestRecord(body.records ?? [])
    return { ok: true }
  }

  @Post('hire-status')
  async saveHireStatus(@Body() body: { record: JobHireStatusRecord }): Promise<{ ok: true }> {
    await saveJobHireStatusRecord(body.record)
    return { ok: true }
  }
}
