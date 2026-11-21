import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import { AiFilterVerificationCache } from '../entities/AiFilterVerificationCache.js'

export const AI_FILTER_VERIFICATION_CACHE_MAX_ENTRIES = 10000
export const AI_FILTER_VERIFICATION_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000
const TOUCH_THROTTLE_MS = 60 * 60 * 1000
const MAX_BATCH_SIZE = 1000

const DECISION_FIELDS = [
  'status',
  'reasonType',
  'matchScore',
  'explain',
  'reason',
  'shouldMarkNotSuit'
] as const

export interface AiFilterVerificationCacheEntryInput {
  cacheKey: string
  stage: string
  promptHash: string
  model: string
  encryptJobId?: string
  jobHash: string
  decisionJson: string
}

export interface AiFilterVerificationCacheEntryView {
  cacheKey: string
  stage: string
  promptHash: string
  model: string
  encryptJobId: string
  jobHash: string
  decisionJson: string
  lastUsedAt: string
}

function toSqliteDatetime(date: Date): string {
  return date.toISOString().replace('T', ' ').replace('Z', '')
}

function normalizeKeys(keys: unknown): string[] {
  if (!Array.isArray(keys)) return []
  return [...new Set(keys.filter((key): key is string => typeof key === 'string' && !!key))].slice(
    0,
    MAX_BATCH_SIZE
  )
}

function requiredString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} 必须是非空字符串`)
  }
  return value
}

/** 即使调用方漏了清洗，也只落白名单字段，避免思考内容/凭据进缓存。 */
function sanitizeDecisionJson(raw: unknown): string {
  if (typeof raw !== 'string' || !raw) throw new Error('decisionJson 必须是非空字符串')
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('decisionJson 不是合法 JSON')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('decisionJson 必须是 JSON 对象')
  }
  const source = parsed as Record<string, unknown>
  const decision: Record<string, unknown> = {}
  for (const field of DECISION_FIELDS) {
    if (field in source) decision[field] = source[field]
  }
  return JSON.stringify(decision)
}

function normalizeEntry(raw: AiFilterVerificationCacheEntryInput) {
  const stage = requiredString(raw?.stage, 'stage')
  if (stage !== 'list' && stage !== 'detail') {
    throw new Error('stage 必须是 list 或 detail')
  }
  return {
    cacheKey: requiredString(raw?.cacheKey, 'cacheKey'),
    stage,
    promptHash: requiredString(raw?.promptHash, 'promptHash'),
    model: requiredString(raw?.model, 'model'),
    encryptJobId:
      typeof raw?.encryptJobId === 'string' && raw.encryptJobId ? raw.encryptJobId : null,
    jobHash: requiredString(raw?.jobHash, 'jobHash'),
    decisionJson: sanitizeDecisionJson(raw?.decisionJson)
  }
}

function toView(row: AiFilterVerificationCache): AiFilterVerificationCacheEntryView {
  return {
    cacheKey: row.cacheKey,
    stage: row.stage,
    promptHash: row.promptHash,
    model: row.model,
    encryptJobId: row.encryptJobId ?? '',
    jobHash: row.jobHash,
    decisionJson: row.decisionJson,
    lastUsedAt:
      row.lastUsedAt instanceof Date
        ? row.lastUsedAt.toISOString()
        : String(row.lastUsedAt ?? '')
  }
}

export async function batchGetAiFilterVerificationCache(
  dataSource: DataSource,
  keys: unknown,
  now = new Date()
): Promise<AiFilterVerificationCacheEntryView[]> {
  const normalizedKeys = normalizeKeys(keys)
  if (!normalizedKeys.length) return []
  const repository = dataSource.getRepository(AiFilterVerificationCache)
  const rows = await repository.find({ where: { cacheKey: In(normalizedKeys) } })
  const touchKeys = rows
    .filter(
      (row) =>
        now.getTime() - new Date(row.lastUsedAt).getTime() >= TOUCH_THROTTLE_MS
    )
    .map((row) => row.cacheKey)
  if (touchKeys.length) {
    await repository
      .createQueryBuilder()
      .update()
      .set({ lastUsedAt: now, useCount: () => 'useCount + 1' })
      .where('cacheKey IN (:...keys)', { keys: touchKeys })
      .execute()
  }
  return rows.map(toView)
}

export async function touchAiFilterVerificationCache(
  dataSource: DataSource,
  keys: unknown,
  now = new Date()
): Promise<number> {
  const normalizedKeys = normalizeKeys(keys)
  if (!normalizedKeys.length) return 0
  const result = await dataSource
    .getRepository(AiFilterVerificationCache)
    .createQueryBuilder()
    .update()
    .set({ lastUsedAt: now, useCount: () => 'useCount + 1' })
    .where('cacheKey IN (:...keys)', { keys: normalizedKeys })
    .execute()
  return result.affected ?? 0
}

export async function upsertAiFilterVerificationCache(
  dataSource: DataSource,
  entries: unknown,
  now = new Date()
): Promise<{ upserted: number; deleted: number }> {
  if (!Array.isArray(entries)) throw new Error('entries 必须是数组')
  const normalized = new Map<string, ReturnType<typeof normalizeEntry>>()
  for (const raw of entries.slice(0, MAX_BATCH_SIZE)) {
    const entry = normalizeEntry(raw as AiFilterVerificationCacheEntryInput)
    normalized.set(entry.cacheKey, entry)
  }
  if (!normalized.size) return { upserted: 0, deleted: 0 }

  const createdAt = toSqliteDatetime(now)
  const sql =
    `INSERT INTO "ai_filter_verification_cache" ` +
    `("cacheKey", "stage", "promptHash", "model", "encryptJobId", "jobHash", "decisionJson", "createdAt", "lastUsedAt", "useCount") ` +
    `VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0) ` +
    `ON CONFLICT("cacheKey") DO UPDATE SET ` +
    `"stage" = excluded."stage", ` +
    `"promptHash" = excluded."promptHash", ` +
    `"model" = excluded."model", ` +
    `"encryptJobId" = excluded."encryptJobId", ` +
    `"jobHash" = excluded."jobHash", ` +
    `"decisionJson" = excluded."decisionJson", ` +
    `"lastUsedAt" = excluded."lastUsedAt"`

  await dataSource.transaction(async (manager) => {
    for (const entry of normalized.values()) {
      await manager.query(sql, [
        entry.cacheKey,
        entry.stage,
        entry.promptHash,
        entry.model,
        entry.encryptJobId,
        entry.jobHash,
        entry.decisionJson,
        createdAt,
        createdAt
      ])
    }
  })

  const deleted = await pruneAiFilterVerificationCache(dataSource, now)
  return { upserted: normalized.size, deleted }
}

export async function pruneAiFilterVerificationCache(
  dataSource: DataSource,
  now = new Date(),
  { maxEntries = AI_FILTER_VERIFICATION_CACHE_MAX_ENTRIES } = {}
): Promise<number> {
  const repository = dataSource.getRepository(AiFilterVerificationCache)
  const cutoff = toSqliteDatetime(
    new Date(now.getTime() - AI_FILTER_VERIFICATION_CACHE_TTL_MS)
  )
  const expired = await repository
    .createQueryBuilder()
    .delete()
    .where('lastUsedAt < :cutoff', { cutoff })
    .execute()
  let deleted = expired.affected ?? 0

  const total = await repository.count()
  const excess = total - maxEntries
  if (excess > 0) {
    const oldest = await repository.find({
      select: { id: true },
      order: { lastUsedAt: 'ASC', id: 'ASC' },
      take: excess
    })
    if (oldest.length) {
      const result = await repository.delete({ id: In(oldest.map((row) => row.id)) })
      deleted += result.affected ?? 0
    }
  }
  return deleted
}
