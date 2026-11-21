import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import { JobInfoChangeLog } from '../entities/JobInfoChangeLog.js'
import { JobInfo } from '../entities/JobInfo.js'
import { BossInfoChangeLog } from '../entities/BossInfoChangeLog.js'
import { CompanyInfoChangeLog } from '../entities/CompanyInfoChangeLog.js'
import { BossActiveStatusRecord } from '../entities/BossActiveStatusRecord.js'

export interface PreviewJobSnapshotRow {
  jobJson: string
  bossJson: string | null
  companyJson: string | null
  activeStatus: string | null
}

const MAX_LIMIT = 1000
const QUERY_CHUNK = 500

function parseJson(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'string' || !value) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

function chunk<T>(items: T[], size = QUERY_CHUNK): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}

async function findLatestByKey<T extends { id: number; updateTime: Date }>(
  rows: T[],
  keyOf: (row: T) => string
): Promise<Map<string, T>> {
  const result = new Map<string, T>()
  for (const row of rows) {
    const key = keyOf(row)
    if (!key || result.has(key)) continue
    result.set(key, row)
  }
  return result
}

/**
 * 构建 mock 预览所需的职位快照行。
 *
 * 与 `packages/mock-boss-site/server/job-source.mjs` 的 SQL 口径保持一致：
 * 先取最新职位变更，再按职位补齐招聘者、公司与活跃度的最新快照。
 * 这里只读，不触发抓取或真实 BOSS 请求。
 */
export async function getPreviewJobSnapshotRows(
  dataSource: DataSource,
  limitInput = 500
): Promise<PreviewJobSnapshotRow[]> {
  const limit = Math.max(1, Math.min(MAX_LIMIT, Number(limitInput) || 500))

  const jobLogs = await dataSource.getRepository(JobInfoChangeLog).find({
    order: { updateTime: 'DESC' },
    take: limit * 3
  })
  const seenJobIds = new Set<string>()
  const jobs: Record<string, unknown>[] = []
  for (const log of jobLogs) {
    const job = parseJson(log.dataAsJson)
    if (!job) continue
    const encryptId = typeof job.encryptId === 'string' ? job.encryptId : ''
    if (!encryptId || seenJobIds.has(encryptId)) continue
    seenJobIds.add(encryptId)
    jobs.push(job)
    if (jobs.length >= limit) break
  }
  if (!jobs.length) return []

  const jobIds = jobs.map((job) => String(job.encryptId))
  const bossIds = [
    ...new Set(
      jobs
        .map((job) => (typeof job.encryptUserId === 'string' ? job.encryptUserId : ''))
        .filter(Boolean)
    )
  ]

  const companyIdByJobId = new Map<string, string>()
  for (const ids of chunk(jobIds)) {
    const rows = await dataSource.getRepository(JobInfo).find({
      where: { encryptJobId: In(ids) },
      select: { encryptJobId: true, encryptCompanyId: true }
    })
    for (const row of rows) {
      if (row.encryptJobId && row.encryptCompanyId) {
        companyIdByJobId.set(row.encryptJobId, row.encryptCompanyId)
      }
    }
  }

  const bossJsonById = new Map<string, string>()
  for (const ids of chunk(bossIds)) {
    const rows = await dataSource.getRepository(BossInfoChangeLog).find({
      where: { encryptBossId: In(ids) },
      order: { updateTime: 'DESC', id: 'DESC' }
    })
    const latest = await findLatestByKey(rows, (row) => row.encryptBossId)
    for (const [bossId, row] of latest) bossJsonById.set(bossId, row.dataAsJson)
  }

  const activeStatusByBossId = new Map<string, string | null>()
  for (const ids of chunk(bossIds)) {
    const rows = await dataSource.getRepository(BossActiveStatusRecord).find({
      where: { encryptBossId: In(ids) },
      order: { updateTime: 'DESC', id: 'DESC' }
    })
    const latest = await findLatestByKey(rows, (row) => row.encryptBossId)
    for (const [bossId, row] of latest) {
      const value =
        typeof row.lastActiveStatus === 'string' && row.lastActiveStatus.trim()
          ? row.lastActiveStatus.trim()
          : null
      activeStatusByBossId.set(bossId, value)
    }
  }

  const companyIds = [...new Set([...companyIdByJobId.values()].filter(Boolean))]
  const companyJsonById = new Map<string, string>()
  for (const ids of chunk(companyIds)) {
    const rows = await dataSource.getRepository(CompanyInfoChangeLog).find({
      where: { encryptCompanyId: In(ids) },
      order: { updateTime: 'DESC', id: 'DESC' }
    })
    const latest = await findLatestByKey(rows, (row) => row.encryptCompanyId)
    for (const [companyId, row] of latest) {
      companyJsonById.set(companyId, row.dataAsJson)
    }
  }

  return jobs.map((job) => {
    const encryptId = String(job.encryptId)
    const encryptUserId =
      typeof job.encryptUserId === 'string' ? job.encryptUserId : ''
    const encryptCompanyId = companyIdByJobId.get(encryptId) ?? ''
    return {
      jobJson: JSON.stringify(job),
      bossJson: bossJsonById.get(encryptUserId) ?? null,
      companyJson: companyJsonById.get(encryptCompanyId) ?? null,
      activeStatus: activeStatusByBossId.get(encryptUserId) ?? null
    }
  })
}
