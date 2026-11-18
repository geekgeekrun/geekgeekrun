import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import type { DataSource } from 'typeorm'
import { initDb } from '../data/init-db.js'
import { AddSalaryTypeToJobInfo1794400000000 } from './1794400000000-AddSalaryTypeToJobInfo.js'

const VIEWS = [
  'v_boss_library',
  'v_chat_startup_log',
  'v_company_library',
  'v_job_library',
  'v_mark_as_not_suit_log'
]

async function columnNames(ds: DataSource, table: string): Promise<string[]> {
  const rows = (await ds.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>
  return rows.map((row) => row.name)
}

describe('AddSalaryTypeToJobInfo', () => {
  it('从旧 job_info/旧视图升级：加列、保留旧行、重建视图暴露新列', async () => {
    const dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-salary-migration-'))
    const ds = (await initDb(path.join(dbDir, 'public.db'))) as DataSource
    try {
      for (const view of VIEWS) {
        await ds.query(`DROP VIEW IF EXISTS "${view}"`)
      }
      await ds.query('DROP TABLE job_info')
      await ds.query(`
        CREATE TABLE job_info (
          encryptJobId varchar PRIMARY KEY NOT NULL,
          jobName varchar NOT NULL,
          positionName varchar NOT NULL,
          salaryLow integer,
          salaryHigh integer,
          salaryMonth integer,
          experienceName varchar NOT NULL,
          publishDate datetime,
          degreeName varchar,
          address varchar,
          description varchar NOT NULL,
          encryptBossId varchar NOT NULL,
          encryptCompanyId varchar NOT NULL
        )
      `)
      await ds.query(`
        INSERT INTO job_info (
          encryptJobId, jobName, positionName, salaryLow, salaryHigh, salaryMonth,
          experienceName, publishDate, degreeName, address, description,
          encryptBossId, encryptCompanyId
        ) VALUES (
          'old-job', '旧职位', '前端开发', 20, 35, 14,
          '3-5年', NULL, '本科', '杭州', '旧职位描述',
          'old-boss', 'old-company'
        )
      `)
      // 模拟迁移前创建的旧视图：SQLite 会在这里把列固定下来，不含 salaryType/salaryDesc
      await ds.query('CREATE VIEW v_job_library AS SELECT job_info.* FROM job_info')

      const queryRunner = ds.createQueryRunner()
      await queryRunner.connect()
      try {
        await new AddSalaryTypeToJobInfo1794400000000().up(queryRunner)
      } finally {
        await queryRunner.release()
      }

      expect(await columnNames(ds, 'job_info')).toEqual(
        expect.arrayContaining(['salaryType', 'salaryDesc'])
      )
      const oldJobRows = (await ds.query(
        'SELECT * FROM job_info WHERE encryptJobId = ?',
        ['old-job']
      )) as Array<Record<string, unknown>>
      expect(oldJobRows).toHaveLength(1)
      expect(oldJobRows[0]).toMatchObject({
        salaryLow: 20,
        salaryHigh: 35,
        salaryMonth: 14,
        salaryType: null,
        salaryDesc: null
      })

      expect(await columnNames(ds, 'v_job_library')).toEqual(
        expect.arrayContaining(['salaryType', 'salaryDesc'])
      )
      const oldViewRows = (await ds.query(
        'SELECT * FROM v_job_library WHERE encryptJobId = ?',
        ['old-job']
      )) as Array<Record<string, unknown>>
      expect(oldViewRows).toHaveLength(1)
      expect(oldViewRows[0]).toMatchObject({
        salaryLow: 20,
        salaryHigh: 35,
        salaryMonth: 14,
        salaryType: null,
        salaryDesc: null
      })
    } finally {
      await ds.destroy().catch(() => undefined)
      fs.rmSync(dbDir, { recursive: true, force: true })
    }
  }, 60_000)
})
