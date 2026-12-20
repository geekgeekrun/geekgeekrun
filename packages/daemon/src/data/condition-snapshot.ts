import { createHash } from 'node:crypto'
import type { DataSource } from 'typeorm'
import { FilterConditionSnapshot } from '../entities/FilterConditionSnapshot.js'

/**
 * 把任意 JSON 值转成**规范化字符串**：对象键递归排序，数组保持顺序。
 *
 * 为什么要规范化：筛选条件的来源是配置文件，同一个语义可能因字段顺序不同
 * 产生不同字符串。只有规范化后才能用 hash 判断「是不是同一份条件」。
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value) ?? null)
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue)
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortValue(source[key])
    }
    return sorted
  }
  return value
}

/** sha256(canonicalJson) —— 快照表的唯一键 */
export function conditionSnapshotId(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex')
}

/**
 * 保存一份筛选条件快照并返回 id。
 *
 * 相同内容（规范化后）重复调用只会保留第一份：`INSERT OR IGNORE`。
 */
export async function saveFilterConditionSnapshot(
  dataSource: DataSource,
  conditions: unknown
): Promise<string> {
  const content = canonicalJson(conditions)
  const id = conditionSnapshotId(content)
  const repository = dataSource.getRepository(FilterConditionSnapshot)

  await repository
    .createQueryBuilder()
    .insert()
    .into(FilterConditionSnapshot)
    .values({ id, content, createdAt: new Date() })
    .orIgnore()
    .execute()

  return id
}
