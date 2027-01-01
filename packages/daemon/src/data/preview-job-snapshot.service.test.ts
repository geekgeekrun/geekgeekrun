import { afterEach, describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { JobInfoChangeLog } from '../entities/JobInfoChangeLog.js'
import { JobInfo } from '../entities/JobInfo.js'
import { BossInfoChangeLog } from '../entities/BossInfoChangeLog.js'
import { CompanyInfoChangeLog } from '../entities/CompanyInfoChangeLog.js'
import { BossActiveStatusRecord } from '../entities/BossActiveStatusRecord.js'
import { getPreviewJobSnapshotRows } from './preview-job-snapshot.service.js'

let dataSource: DataSource | null = null

afterEach(async () => {
  await dataSource?.destroy()
  dataSource = null
})

async function db() {
  dataSource = await initDb(':memory:')
  return dataSource
}

async function seedJob(
  ds: DataSource,
  index: number,
  { bossTime = new Date('2026-11-20T00:00:00.000Z'), active = '今日活跃' } = {}
) {
  const jobId = `job-${index}`
  const bossId = `boss-${index}`
  const companyId = `company-${index}`
  const jobJson = {
    encryptId: jobId,
    encryptUserId: bossId,
    jobName: `职位${index}`,
    positionName: '前端开发',
    salaryDesc: '20-30K',
    postDescription: `描述${index}`,
    locationName: '北京',
    address: '北京·昌平区'
  }
  await ds.getRepository(JobInfoChangeLog).save({
    encryptJobId: jobId,
    updateTime: new Date(2026, 10, 20, 0, 0, index % 60),
    dataAsJson: JSON.stringify(jobJson)
  })
  await ds.getRepository(JobInfo).save({
    encryptJobId: jobId,
    jobName: `职位${index}`,
    positionName: '前端开发',
    experienceName: '3-5年',
    degreeName: '本科',
    description: `描述${index}`,
    encryptBossId: bossId,
    encryptCompanyId: companyId
  })
  await ds.getRepository(BossInfoChangeLog).save({
    encryptBossId: bossId,
    updateTime: bossTime,
    dataAsJson: JSON.stringify({ name: '招聘者', title: 'HR' })
  })
  await ds.getRepository(CompanyInfoChangeLog).save({
    encryptCompanyId: companyId,
    updateTime: new Date('2026-11-20T00:00:00.000Z'),
    dataAsJson: JSON.stringify({ brandName: `公司${index}` })
  })
  await ds.getRepository(BossActiveStatusRecord).save({
    encryptBossId: bossId,
    lastActiveStatus: active,
    updateTime: new Date('2026-11-20T00:00:00.000Z')
  })
}

describe('getPreviewJobSnapshotRows', () => {
  it('空库返回空集', async () => {
    const ds = await db()
    await expect(getPreviewJobSnapshotRows(ds)).resolves.toEqual([])
  })

  it('返回职位、招聘者、公司与活跃度的最新快照', async () => {
    const ds = await db()
    await seedJob(ds, 1)
    await ds.getRepository(BossInfoChangeLog).save({
      encryptBossId: 'boss-1',
      updateTime: new Date('2026-11-21T00:00:00.000Z'),
      dataAsJson: JSON.stringify({ name: '最新招聘者', title: 'CTO' })
    })
    await ds.getRepository(BossActiveStatusRecord).save({
      encryptBossId: 'boss-1',
      lastActiveStatus: '本周活跃',
      updateTime: new Date('2026-11-21T00:00:00.000Z')
    })

    const rows = await getPreviewJobSnapshotRows(ds)
    expect(rows).toHaveLength(1)
    expect(JSON.parse(rows[0].jobJson)).toMatchObject({
      encryptId: 'job-1',
      encryptUserId: 'boss-1'
    })
    expect(JSON.parse(rows[0].bossJson!)).toMatchObject({ name: '最新招聘者' })
    expect(JSON.parse(rows[0].companyJson!)).toMatchObject({ brandName: '公司1' })
    expect(rows[0].activeStatus).toBe('本周活跃')
  })

  it('缺少关联快照时返回 null，而不是编造数据', async () => {
    const ds = await db()
    await ds.getRepository(JobInfoChangeLog).save({
      encryptJobId: 'job-x',
      updateTime: new Date('2026-11-20T00:00:00.000Z'),
      dataAsJson: JSON.stringify({ encryptId: 'job-x', encryptUserId: 'boss-x' })
    })
    const rows = await getPreviewJobSnapshotRows(ds)
    expect(rows).toHaveLength(1)
    expect(rows[0].bossJson).toBeNull()
    expect(rows[0].companyJson).toBeNull()
    expect(rows[0].activeStatus).toBeNull()
  })

  it('最多返回 limit 条，且按最新职位变更优先', async () => {
    const ds = await db()
    await seedJob(ds, 1)
    await seedJob(ds, 2)
    await ds.getRepository(JobInfoChangeLog).update(
      { encryptJobId: 'job-1' },
      { updateTime: new Date('2026-11-21T00:00:00.000Z') }
    )
    const rows = await getPreviewJobSnapshotRows(ds, 1)
    expect(rows).toHaveLength(1)
    expect(JSON.parse(rows[0].jobJson).encryptId).toBe('job-1')
  })

  it(
    '500 条职位快照在可接受时间内返回',
    async () => {
      const ds = await db()
      for (let index = 0; index < 500; index += 1) {
        await seedJob(ds, index)
      }
      const startedAt = Date.now()
      const rows = await getPreviewJobSnapshotRows(ds, 500)
      const elapsed = Date.now() - startedAt
      expect(rows).toHaveLength(500)
      expect(rows.every((row) => row.bossJson && row.companyJson)).toBe(true)
      expect(elapsed).toBeLessThan(5000)
    },
    // 造数包含 500×5 次 SQLite 写入，CI 慢 runner 上可能超过 Vitest 默认 5s；
    // 这里要卡的是查询本身的 elapsed < 5000，不是造数耗时。
    60_000
  )
})
