import { createHash } from 'node:crypto'
import type { DataSource, Repository } from 'typeorm'
import { FilterFavorite } from '../entities/FilterFavorite.js'
import { FilterHistory } from '../entities/FilterHistory.js'
import { canonicalJson } from './condition-snapshot.js'

export const FILTER_ASSET_KINDS = ['prompt', 'regex', 'search'] as const
export type FilterAssetKind = (typeof FILTER_ASSET_KINDS)[number]
export type FilterLibraryScope = 'history' | 'favorite'

export interface FilterAssetView {
  id: string
  kind: FilterAssetKind
  content: string | Record<string, unknown>
  createdAt: Date
  updatedAt: Date
  lastUsedAt: Date
}

type FilterAssetEntity = FilterHistory | FilterFavorite

function repoOf(
  dataSource: DataSource,
  scope: FilterLibraryScope
): Repository<FilterAssetEntity> {
  return dataSource.getRepository(scope === 'history' ? FilterHistory : FilterFavorite)
}

export function assertFilterKind(kind: unknown): FilterAssetKind {
  if (kind !== 'prompt' && kind !== 'regex' && kind !== 'search') {
    throw new Error('UNKNOWN_FILTER_ASSET_KIND')
  }
  return kind
}

/** content 对 prompt 是原文，对 regex / search 是对象；返回写入数据库的字符串。 */
export function serializeFilterContent(kind: FilterAssetKind, content: unknown): string {
  if (kind === 'prompt') {
    if (typeof content !== 'string' || !content.trim()) {
      throw new Error('PROMPT_CONTENT_REQUIRED')
    }
    return content.trim()
  }
  if (content === null || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error(
      kind === 'search' ? 'SEARCH_CONTENT_OBJECT_REQUIRED' : 'REGEX_CONTENT_OBJECT_REQUIRED'
    )
  }
  return canonicalJson(content)
}

export function filterAssetId(kind: FilterAssetKind, storedContent: string): string {
  return createHash('sha256').update(`${kind}\n${storedContent}`, 'utf8').digest('hex')
}

function toView(entity: FilterAssetEntity, kind: FilterAssetKind): FilterAssetView {
  return {
    id: entity.id,
    kind,
    content: kind === 'prompt' ? entity.content : JSON.parse(entity.content),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
    lastUsedAt: entity.lastUsedAt
  }
}

export async function listFilterAssets(
  dataSource: DataSource,
  scope: FilterLibraryScope,
  kind: FilterAssetKind,
  limit = 200
): Promise<FilterAssetView[]> {
  const repository = repoOf(dataSource, scope)
  const rows = await repository
    .createQueryBuilder('asset')
    .where('asset.kind = :kind', { kind })
    .orderBy('asset.lastUsedAt', 'DESC')
    .addOrderBy('asset.updatedAt', 'DESC')
    .take(Math.max(1, Math.min(500, limit)))
    .getMany()
  return rows.map((row) => toView(row, kind))
}

/** upsert：相同 kind + 内容只保留一行，并刷新最后使用时间。 */
export async function saveFilterAsset(
  dataSource: DataSource,
  scope: FilterLibraryScope,
  kindInput: unknown,
  content: unknown
): Promise<FilterAssetView> {
  const kind = assertFilterKind(kindInput)
  const storedContent = serializeFilterContent(kind, content)
  const id = filterAssetId(kind, storedContent)
  const repository = repoOf(dataSource, scope)
  const now = new Date()
  const existing = await repository.findOneBy({ id })
  if (existing) {
    existing.content = storedContent
    existing.updatedAt = now
    existing.lastUsedAt = now
    await repository.save(existing)
    return toView(existing, kind)
  }
  const row = repository.create({
    id,
    kind,
    content: storedContent,
    createdAt: now,
    updatedAt: now,
    lastUsedAt: now
  })
  await repository.save(row)
  return toView(row, kind)
}

/** 回填时刷新 lastUsedAt；不存在时返回 null。 */
export async function touchFilterAsset(
  dataSource: DataSource,
  scope: FilterLibraryScope,
  id: string
): Promise<FilterAssetView | null> {
  const repository = repoOf(dataSource, scope)
  const row = await repository.findOneBy({ id })
  if (!row) return null
  row.lastUsedAt = new Date()
  row.updatedAt = row.lastUsedAt
  await repository.save(row)
  return toView(row, assertFilterKind(row.kind))
}

export async function removeFilterAsset(
  dataSource: DataSource,
  scope: FilterLibraryScope,
  id: string
): Promise<boolean> {
  const result = await repoOf(dataSource, scope).delete({ id })
  return Boolean(result.affected)
}
