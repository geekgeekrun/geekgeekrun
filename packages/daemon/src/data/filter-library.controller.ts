import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Query
} from '@nestjs/common'
import { getDataSource } from './data-source.js'
import {
  assertFilterKind,
  listFilterAssets,
  removeFilterAsset,
  saveFilterAsset,
  touchFilterAsset,
  type FilterLibraryScope
} from './filter-library.service.js'

function parseKind(value: unknown) {
  try {
    return assertFilterKind(value)
  } catch {
    throw new BadRequestException('`kind` 必须是 prompt、regex 或 search')
  }
}

function parseScope(value: unknown): FilterLibraryScope {
  if (value !== 'history' && value !== 'favorite') {
    throw new BadRequestException('`scope` 必须是 history 或 favorite')
  }
  return value
}

function parseLimit(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 200
}

@Controller('api/filter')
export class FilterLibraryController {
  @Get(':scope')
  async list(
    @Param('scope') scope: string,
    @Query('kind') kind: unknown,
    @Query('limit') limit?: string
  ) {
    return listFilterAssets(
      await getDataSource(),
      parseScope(scope),
      parseKind(kind),
      parseLimit(limit)
    )
  }

  @Post(':scope')
  async save(
    @Param('scope') scope: string,
    @Body() body: { kind?: unknown; content?: unknown }
  ) {
    const kind = parseKind(body?.kind)
    try {
      return await saveFilterAsset(await getDataSource(), parseScope(scope), kind, body?.content)
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : String(err))
    }
  }

  @Post(':scope/:id/use')
  async use(@Param('scope') scope: string, @Param('id') id: string) {
    const result = await touchFilterAsset(await getDataSource(), parseScope(scope), id)
    if (!result) throw new NotFoundException('FILTER_ASSET_NOT_FOUND')
    return result
  }

  @Delete(':scope/:id')
  async remove(@Param('scope') scope: string, @Param('id') id: string) {
    const removed = await removeFilterAsset(await getDataSource(), parseScope(scope), id)
    if (!removed) throw new NotFoundException('FILTER_ASSET_NOT_FOUND')
    return { ok: true }
  }
}
