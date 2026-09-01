import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import {
  getJobHistoryByEncryptId,
  isRecordQueryName,
  queryRecords,
  saveAndGetCurrentRunRecord
} from './queries.js'
import {
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord
} from './persistence-write.service.js'

/**
 * **新旧两条通道的等价性比对**——P9 验收用例。
 *
 * 造数据用 daemon 本地 persistence-write.service（直接注入 DataSource，不走 HTTP）；
 * 读路径比对：legacy 按实体名字符串取仓库、新实现 queryRecords —— 两条都跑在同一个
 * DataSource 上，验证分页默认值、排序字段、空值处理完全一致。
 *
 * 顺序上必须先比对、后删除旧通道：反过来做，每一处差异都会变成「界面上数据不对」
 * 这种极难归因的报障。
 */

let dataSource: DataSource
let dbDir: string

// —— 以下 legacy* 逐字照抄自迁移前的 worker 实现（含缺省值与排序） ——
async function legacyPaged(entityName: string, pageNo?: number, pageSize?: number, order?: object) {
  if (!pageNo) pageNo = 1
  if (!pageSize) pageSize = 10
  const repository = dataSource.getRepository(entityName)
  const [data, totalItemCount] = await repository.findAndCount({
    skip: (pageNo - 1) * pageSize,
    take: pageSize,
    ...(order ? { order } : {})
  } as never)
  return { data, pageNo, totalItemCount }
}
const legacy = {
  autoStartChatRecord: (p: { pageNo?: number; pageSize?: number }) =>
    legacyPaged('VChatStartupLog', p.pageNo, p.pageSize, { date: 'DESC' }),
  markAsNotSuitRecord: (p: { pageNo?: number; pageSize?: number }) =>
    legacyPaged('VMarkAsNotSuitLog', p.pageNo, p.pageSize, { date: 'DESC' }),
  jobLibrary: (p: { pageNo?: number; pageSize?: number }) =>
    legacyPaged('VJobLibrary', p.pageNo, p.pageSize),
  companyLibrary: (p: { pageNo?: number; pageSize?: number }) =>
    legacyPaged('VCompanyLibrary', p.pageNo, p.pageSize),
  bossLibrary: (p: { pageNo?: number; pageSize?: number }) =>
    legacyPaged('VBossLibrary', p.pageNo, p.pageSize)
}
const legacyJobHistory = (encryptJobId: string) =>
  dataSource.getRepository('JobInfoChangeLog').find({ where: { encryptJobId } })

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-equiv-'))
  dataSource = (await initDb(path.join(dbDir, 'public.db'))) as DataSource

  // 造够跨页的数据：25 条开聊记录 + 25 条标记记录，日期各不相同以便排序可判别
  for (let i = 0; i < 25; i += 1) {
    await saveChatStartupRecord(
      { jobInfo: { encryptId: `job-${i}` } },
      { encryptUserId: 'me' },
      { chatStartupFrom: 1, jobSource: 1 },
      dataSource
    )
    await saveMarkAsNotSuitRecord(
      { jobInfo: { encryptId: `job-${i}` } },
      { encryptUserId: 'me' },
      { markFrom: 1, jobSource: 1 },
      dataSource
    )
    // 让 date 互不相同，否则倒序在同值上是不稳定的，比对会变成随机通过
    await new Promise((r) => setTimeout(r, 2))
  }
}, 60_000)

afterAll(async () => {
  await dataSource?.destroy()
  fs.rmSync(dbDir, { recursive: true, force: true })
})

const QUERY_NAMES = [
  'autoStartChatRecord',
  'markAsNotSuitRecord',
  'jobLibrary',
  'companyLibrary',
  'bossLibrary'
] as const

const PAGINGS = [
  { label: '缺省（不传页码与每页条数）', paging: {} },
  { label: '第 1 页', paging: { pageNo: 1, pageSize: 10 } },
  { label: '第 2 页（跨页）', paging: { pageNo: 2, pageSize: 10 } },
  { label: '末页边界', paging: { pageNo: 3, pageSize: 10 } },
  { label: '越界页', paging: { pageNo: 99, pageSize: 10 } },
  { label: '每页 1 条', paging: { pageNo: 2, pageSize: 1 } },
  { label: '每页大于总数', paging: { pageNo: 1, pageSize: 1000 } }
]

describe('新旧通道逐字段一致', () => {
  for (const name of QUERY_NAMES) {
    for (const { label, paging } of PAGINGS) {
      it(`${name} · ${label}`, async () => {
        const before = await legacy[name](paging)
        const after = await queryRecords(dataSource, name, paging)
        expect(JSON.parse(JSON.stringify(after))).toEqual(JSON.parse(JSON.stringify(before)))
      })
    }
  }

  it('按加密职位 id 查历史', async () => {
    const before = await legacyJobHistory('job-3')
    const after = await getJobHistoryByEncryptId(dataSource, 'job-3')
    expect(JSON.parse(JSON.stringify(after))).toEqual(JSON.parse(JSON.stringify(before)))
  })

  it('isRecordQueryName 覆盖全部 5 个查询名', () => {
    for (const n of QUERY_NAMES) {
      expect(isRecordQueryName(n)).toBe(true)
    }
    expect(isRecordQueryName('nonexistent')).toBe(false)
  })
})

describe('分页语义的具体断言（不只是「两边一样」）', () => {
  it('缺省就是第 1 页、每页 10 条', async () => {
    const res = await queryRecords(dataSource, 'autoStartChatRecord', {})
    expect(res.pageNo).toBe(1)
    expect(res.data).toHaveLength(10)
    expect(res.totalItemCount).toBe(25)
  })

  it('总条数是全表条数，不是本页条数', async () => {
    const res = await queryRecords(dataSource, 'autoStartChatRecord', { pageNo: 3, pageSize: 10 })
    expect(res.data).toHaveLength(5)
    expect(res.totalItemCount).toBe(25)
  })

  it('开聊记录按 date 倒序', async () => {
    const res = await queryRecords(dataSource, 'autoStartChatRecord', { pageNo: 1, pageSize: 25 })
    const dates = res.data.map((it) => new Date(it.date as unknown as string).getTime())
    expect([...dates].sort((a, b) => b - a)).toEqual(dates)
  })

  // 三个库在旧实现里**不排序**。加一个「看起来更合理」的排序就是改变行为。
  it('职位库不带排序——与旧实现一致', async () => {
    const res = await queryRecords(dataSource, 'jobLibrary', {})
    expect(res.pageNo).toBe(1)
    expect(Array.isArray(res.data)).toBe(true)
  })
})

describe('那一处写入', () => {
  it('创建运行记录并带回 id 与时间', async () => {
    const record = await saveAndGetCurrentRunRecord(dataSource)
    expect(typeof record.id).toBe('number')
    expect(record.date).toBeInstanceOf(Date)
  })

  it('连续创建得到递增的 id', async () => {
    const a = await saveAndGetCurrentRunRecord(dataSource)
    const b = await saveAndGetCurrentRunRecord(dataSource)
    expect(b.id).toBeGreaterThan(a.id)
  })
})
