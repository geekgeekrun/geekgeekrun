import type { DataSource, FindOptionsOrder, ObjectLiteral } from 'typeorm'

/**
 * 界面所需的数据查询。
 *
 * **逐条照搬**自此前的 worker_threads 通道（`utils/db/worker/index.ts`），包括分页
 * 默认值（页码 1、每页 10）与排序（开聊记录与标记记录按 `date` 倒序，三个库不排序）。
 *
 * 这些细节没有文档，唯一的事实来源就是那份实现本身。本阶段是**通道迁移**，不是
 * 查询语义的重新设计——任何「顺手优化」都会表现为界面上的数据错乱，而且极难归因。
 *
 * 取仓库用**实体名字符串**而不是实体类：`@geekgeekrun/sqlite-plugin` 被跨 CJS/ESM
 * 边界消费，类身份并不可靠——同一个 `dist/entity/X.js` 经不同路径加载会产生两个
 * 不同的类对象，`getRepository(类)` 于是报 “No metadata was found”。按名字取则
 * 只认 DataSource 自己注册的那一份。
 */

export interface PagedResult<T> {
  data: T[]
  pageNo: number
  totalItemCount: number
}

/** 与旧实现一致：缺省页码 1、每页 10 */
function normalizePaging(pageNo?: number, pageSize?: number): { pageNo: number; pageSize: number } {
  return { pageNo: pageNo || 1, pageSize: pageSize || 10 }
}

async function findPaged(
  dataSource: DataSource,
  entityName: string,
  paging: { pageNo?: number; pageSize?: number },
  order?: FindOptionsOrder<ObjectLiteral>
): Promise<PagedResult<ObjectLiteral>> {
  const { pageNo, pageSize } = normalizePaging(paging.pageNo, paging.pageSize)
  const repository = dataSource.getRepository<ObjectLiteral>(entityName)
  const [data, totalItemCount] = await repository.findAndCount({
    skip: (pageNo - 1) * pageSize,
    take: pageSize,
    ...(order ? { order } : {})
  })
  return { data, pageNo, totalItemCount }
}

/** 查询名 -> 实体名 + 排序。**三个库沿用旧实现：不排序**——加一个「看起来更合理」的排序就是改变行为。 */
const QUERY_SPECS = {
  autoStartChatRecord: { entity: 'VChatStartupLog', order: { date: 'DESC' } },
  markAsNotSuitRecord: { entity: 'VMarkAsNotSuitLog', order: { date: 'DESC' } },
  jobLibrary: { entity: 'VJobLibrary', order: undefined },
  companyLibrary: { entity: 'VCompanyLibrary', order: undefined },
  bossLibrary: { entity: 'VBossLibrary', order: undefined }
} as const satisfies Record<
  string,
  { entity: string; order: FindOptionsOrder<ObjectLiteral> | undefined }
>

export type RecordQueryName = keyof typeof QUERY_SPECS

export function isRecordQueryName(name: string): name is RecordQueryName {
  return Object.prototype.hasOwnProperty.call(QUERY_SPECS, name)
}

export function queryRecords(
  dataSource: DataSource,
  name: RecordQueryName,
  paging: { pageNo?: number; pageSize?: number }
): Promise<PagedResult<ObjectLiteral>> {
  const spec = QUERY_SPECS[name]
  return findPaged(dataSource, spec.entity, paging, spec.order)
}

export async function getJobHistoryByEncryptId(
  dataSource: DataSource,
  encryptJobId: string
): Promise<ObjectLiteral[]> {
  return dataSource.getRepository<ObjectLiteral>('JobInfoChangeLog').find({ where: { encryptJobId } })
}

/**
 * 创建并返回一条运行记录。
 *
 * 这是此前那条「只读」通道里**唯一的写入**。它跟着读一起搬过来，否则就得为它单独
 * 保住整个工作线程通道——那样这次迁移的收益归零。
 */
export async function saveAndGetCurrentRunRecord(dataSource: DataSource): Promise<ObjectLiteral> {
  const repository = dataSource.getRepository<ObjectLiteral>('AutoStartChatRunRecord')
  return repository.save(repository.create({ date: new Date() }))
}
