import { Controller, Get, NotFoundException, Param, Post, Query } from '@nestjs/common'
import { getDataSource } from './data-source.js'
import {
  getJobHistoryByEncryptId,
  isRecordQueryName,
  queryRecords,
  saveAndGetCurrentRunRecord
} from './queries.js'

/** `?pageNo=2` 到手是字符串；非法值按缺省处理，与旧实现的 `pageNo || 1` 等价 */
function toPositiveInt(value: unknown): number | undefined {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

@Controller('api/records')
export class RecordsController {
  @Get('job-history/:encryptJobId')
  async jobHistory(@Param('encryptJobId') encryptJobId: string) {
    return getJobHistoryByEncryptId(await getDataSource(), encryptJobId)
  }

  @Post('run-record')
  async createRunRecord() {
    return saveAndGetCurrentRunRecord(await getDataSource())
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
}
