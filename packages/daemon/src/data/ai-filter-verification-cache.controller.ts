import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common'
import { getDataSource } from './data-source.js'
import {
  batchGetAiFilterVerificationCache,
  pruneAiFilterVerificationCache,
  touchAiFilterVerificationCache,
  upsertAiFilterVerificationCache
} from './ai-filter-verification-cache.service.js'

@Controller('api/filter-verification/cache')
export class AiFilterVerificationCacheController {
  @Post('batch-get')
  @HttpCode(200)
  async batchGet(@Body() body: { keys?: unknown }) {
    if (!Array.isArray(body?.keys)) {
      throw new BadRequestException('`keys` 必须是数组')
    }
    return {
      entries: await batchGetAiFilterVerificationCache(await getDataSource(), body.keys)
    }
  }

  @Post('upsert')
  @HttpCode(200)
  async upsert(@Body() body: { entries?: unknown }) {
    if (!Array.isArray(body?.entries)) {
      throw new BadRequestException('`entries` 必须是数组')
    }
    try {
      return await upsertAiFilterVerificationCache(await getDataSource(), body.entries)
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err))
    }
  }

  @Post('touch')
  @HttpCode(200)
  async touch(@Body() body: { keys?: unknown }) {
    if (!Array.isArray(body?.keys)) {
      throw new BadRequestException('`keys` 必须是数组')
    }
    return {
      touched: await touchAiFilterVerificationCache(await getDataSource(), body.keys)
    }
  }

  @Post('prune')
  @HttpCode(200)
  async prune() {
    return {
      deleted: await pruneAiFilterVerificationCache(await getDataSource())
    }
  }
}
