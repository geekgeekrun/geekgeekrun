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
  it.each([
    {
      name: '月薪 K',
      suffix: 'month-k',
      salaryDesc: '20-35K',
      type: SalaryType.MONTH_K,
      low: 20,
      high: 35,
      month: null
    },
    {
      name: '月薪 K + 发薪月数',
      suffix: 'month-k-14',
      salaryDesc: '20-35K·14薪',
      type: SalaryType.MONTH_K,
      low: 20,
      high: 35,
      month: 14
    },
    {
      name: '元/月',
      suffix: 'month-yuan',
      salaryDesc: '10000-15000元/月',
      type: SalaryType.MONTH_YUAN,
      low: 10000,
      high: 15000,
      month: null
    },
    {
      name: '元/周',
      suffix: 'week-yuan',
      salaryDesc: '1000-1200元/周',
      type: SalaryType.WEEK_YUAN,
      low: 1000,
      high: 1200,
      month: null
    },
    {
      name: '元/天',
      suffix: 'day-yuan',
      salaryDesc: '1000-1200元/天',
      type: SalaryType.DAY_YUAN,
      low: 1000,
      high: 1200,
      month: null
    },
    {
      name: '元/时',
      suffix: 'hour-yuan',
      salaryDesc: '100-500元/时',
      type: SalaryType.HOUR_YUAN,
      low: 100,
      high: 500,
      month: null
    }
  ])('保存$name的类型、数值与原始文案', async ({ suffix, salaryDesc, type, low, high, month }) => {
    await saveJobInfoFromRecommendPage(payload(salaryDesc, suffix), dataSource)

    const job = await dataSource.getRepository(JobInfo).findOneByOrFail({
      encryptJobId: `job-${suffix}`
    })
    expect(job.salaryType).toBe(type)
    expect(job.salaryLow).toBe(low)
    expect(job.salaryHigh).toBe(high)
    expect(job.salaryMonth).toBe(month)
    expect(job.salaryDesc).toBe(salaryDesc)

    const view = await dataSource.getRepository(VJobLibrary).findOneByOrFail({
      encryptJobId: `job-${suffix}`
    })
    expect(view.salaryType).toBe(type)
    expect(view.salaryLow).toBe(low)
    expect(view.salaryHigh).toBe(high)
    expect(view.salaryMonth).toBe(month)
    expect(view.salaryDesc).toBe(salaryDesc)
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

    const view = await dataSource.getRepository(VJobLibrary).findOneByOrFail({
      encryptJobId: 'job-negotiable'
    })
    expect(view.salaryType).toBeNull()
    expect(view.salaryDesc).toBe('面议')
  })

  it('三个工资相关视图都暴露 salaryType/salaryDesc', async () => {
    for (const view of ['v_job_library', 'v_chat_startup_log', 'v_mark_as_not_suit_log']) {
      const columns = (await dataSource.query(`PRAGMA table_info(${view})`)) as Array<{
        name: string
      }>
      const names = columns.map((column) => column.name)
      expect(names, view).toEqual(expect.arrayContaining(['salaryType', 'salaryDesc']))
    }
  })
})
