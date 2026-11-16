import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { saveJobInfoFromRecommendPage } from './persistence-write.service.js'
import { JobInfo } from '../entities/JobInfo.js'
import { VJobLibrary } from '../entities/VJobLibrary.js'
import { SalaryType } from '../enums.js'

let dataSource: DataSource
let dbDir: string

function payload(salaryDesc: string, suffix: string) {
  return {
    bossInfo: {
      name: '王五',
      title: 'HR',
      activeTimeDesc: '今日活跃',
      __ggr_encryptBrandId: `brand-${suffix}`
    },
    brandComInfo: {
      encryptBrandId: `brand-${suffix}`,
      brandName: `公司-${suffix}`,
      customerBrandName: `公司-${suffix}`,
      industryName: '互联网',
      stageName: '不需要融资',
      scaleName: '100-499人',
      labels: []
    },
    jobInfo: {
      encryptId: `job-${suffix}`,
      encryptUserId: `boss-${suffix}`,
      jobName: '前端工程师',
      positionName: '前端开发',
      salaryDesc,
      experienceName: '1-3年',
      degreeName: '本科',
      address: '杭州',
      postDescription: '负责前端开发'
    }
  }
}

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-salary-write-'))
  dataSource = (await initDb(path.join(dbDir, 'public.db'))) as DataSource
}, 60_000)

afterAll(async () => {
  await dataSource?.destroy()
  fs.rmSync(dbDir, { recursive: true, force: true })
})

describe('saveJobInfoFromRecommendPage · 薪酬类型', () => {
  it('保存日薪职位的类型、数值与原始文案', async () => {
    await saveJobInfoFromRecommendPage(payload('1000-1200元/天', 'day'), dataSource)

    const job = await dataSource.getRepository(JobInfo).findOneByOrFail({
      encryptJobId: 'job-day'
    })
    expect(job.salaryType).toBe(SalaryType.DAY_YUAN)
    expect(job.salaryLow).toBe(1000)
    expect(job.salaryHigh).toBe(1200)
    expect(job.salaryDesc).toBe('1000-1200元/天')

    const view = await dataSource.getRepository(VJobLibrary).findOneByOrFail({
      encryptJobId: 'job-day'
    })
    expect(view.salaryType).toBe(SalaryType.DAY_YUAN)
    expect(view.salaryDesc).toBe('1000-1200元/天')
  })

  it('无法解析的文案保留原文且类型为空', async () => {
    await saveJobInfoFromRecommendPage(payload('面议', 'negotiable'), dataSource)

    const job = await dataSource.getRepository(JobInfo).findOneByOrFail({
      encryptJobId: 'job-negotiable'
    })
    expect(job.salaryType).toBeNull()
    expect(job.salaryLow).toBeNull()
    expect(job.salaryHigh).toBeNull()
    expect(job.salaryDesc).toBe('面议')
  })
})
