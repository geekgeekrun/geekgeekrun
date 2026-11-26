import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import type { DataSource, QueryRunner } from 'typeorm'
import { initDb } from '../data/init-db.js'
import { AddLlmModelTableAndHash1794600000000 } from './1794600000000-AddLlmModelTableAndHash.js'

const PLAIN_SECRET = 'sk-1234567890abcdef'
const EXPECTED_MASKED = 'sk-1***cdef'

let ds: DataSource
let dbDir: string

async function runMigration(): Promise<void> {
  const queryRunner: QueryRunner = ds.createQueryRunner()
  await queryRunner.connect()
  try {
    await new AddLlmModelTableAndHash1794600000000().up(queryRunner)
  } finally {
    await queryRunner.release()
  }
}

async function columnNames(table: string): Promise<string[]> {
  const rows = (await ds.query(`PRAGMA table_info("${table}")`)) as Array<{ name: string }>
  return rows.map((row) => row.name)
}

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-llm-model-migration-'))
  ds = (await initDb(path.join(dbDir, 'public.db'))) as DataSource

  // 还原成「本迁移之前」的库：没有 llm_model、没有 modelHashId 列、没有视图
  await ds.query('DROP VIEW IF EXISTS v_llm_model_usage_record')
  await ds.query('DROP INDEX IF EXISTS IDX_llm_model_usage_record_modelHashId')
  await ds.query('ALTER TABLE llm_model_usage_record DROP COLUMN modelHashId')
  await ds.query('DROP TABLE IF EXISTS llm_model')

  const start = new Date().toISOString()
  await ds.query(
    `INSERT INTO llm_model_usage_record
      (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, hasError, errorMessage)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['https://api.test.com/v1', 'test-model', PLAIN_SECRET, start, 0, '']
  )
  await ds.query(
    `INSERT INTO llm_model_usage_record
      (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, hasError, errorMessage)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['https://api.test.com/v1', 'test-model', PLAIN_SECRET, start, 0, '']
  )
  await ds.query(
    `INSERT INTO llm_model_usage_record
      (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, hasError, errorMessage)
     VALUES (?, ?, ?, ?, ?, ?)`,
    ['https://api.other.com/v1', 'other-model', null, start, 0, '']
  )

  await runMigration()
})

afterAll(async () => {
  try {
    await ds?.destroy()
  } catch {
    /* ignore */
  }
  fs.rmSync(dbDir, { recursive: true, force: true })
})

describe('AddLlmModelTableAndHash', () => {
  it('创建 llm_model、modelHashId 列、索引与视图', async () => {
    expect(await columnNames('llm_model')).toEqual(
      expect.arrayContaining([
        'modelHashId',
        'providerCompleteApiUrl',
        'model',
        'providerApiSecret',
        'friendlyName'
      ])
    )
    expect(await columnNames('llm_model_usage_record')).toContain('modelHashId')

    const indexes = (await ds.query(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'IDX_llm_model_usage_record_modelHashId'`
    )) as Array<{ name: string }>
    expect(indexes).toHaveLength(1)

    const views = (await ds.query(
      `SELECT name FROM sqlite_master WHERE type = 'view' AND name = 'v_llm_model_usage_record'`
    )) as Array<{ name: string }>
    expect(views).toHaveLength(1)
  })

  it('按去重后的模型组合登记，密钥脱敏，用量行回填哈希', async () => {
    const models = (await ds.query(`SELECT * FROM llm_model`)) as Array<
      Record<string, unknown>
    >
    expect(models).toHaveLength(2)
    const testModel = models.find((row) => row.model === 'test-model')
    expect(testModel?.providerApiSecret).toBe(EXPECTED_MASKED)
    expect(testModel?.providerApiSecret).not.toBe(PLAIN_SECRET)
    expect(testModel?.friendlyName).toBeNull()

    const usages = (await ds.query(
      `SELECT * FROM llm_model_usage_record ORDER BY id`
    )) as Array<Record<string, unknown>>
    expect(usages).toHaveLength(3)
    expect(usages.every((row) => typeof row.modelHashId === 'string' && row.modelHashId)).toBe(true)
    expect(usages[0].modelHashId).toBe(usages[1].modelHashId)
    expect(usages[0].providerApiSecret).toBe(EXPECTED_MASKED)
    expect(usages[2].providerApiSecret).toBeNull()
  })

  it('视图联表返回模型维度，且不丢没有登记的用量行', async () => {
    const rows = (await ds.query(
      `SELECT * FROM v_llm_model_usage_record ORDER BY id`
    )) as Array<Record<string, unknown>>
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatchObject({
      model: 'test-model',
      providerCompleteApiUrl: 'https://api.test.com/v1',
      providerApiSecret: EXPECTED_MASKED,
      friendlyName: null
    })

    await ds.query(
      `INSERT INTO llm_model_usage_record
        (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, hasError, errorMessage, modelHashId)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      ['https://api.orphan.com/v1', 'orphan-model', null, new Date().toISOString(), 0, '']
    )
    const orphanRows = (await ds.query(
      `SELECT id FROM llm_model_usage_record WHERE modelHashId IS NULL ORDER BY id DESC LIMIT 1`
    )) as Array<{ id: number }>
    const withOrphan = (await ds.query(
      `SELECT * FROM v_llm_model_usage_record WHERE id = ?`,
      [orphanRows[0].id]
    )) as Array<Record<string, unknown>>
    expect(withOrphan).toHaveLength(1)
    expect(withOrphan[0].providerCompleteApiUrl).toBeNull()
    expect(withOrphan[0].providerApiSecret).toBeNull()
    await ds.query(`DELETE FROM llm_model_usage_record WHERE id = ?`, [orphanRows[0].id])
  })

  it('重复执行不新增行、不报错', async () => {
    const before = (await ds.query(`SELECT COUNT(1) AS cnt FROM llm_model`)) as Array<{
      cnt: number
    }>
    const beforeUsage = (await ds.query(
      `SELECT COUNT(1) AS cnt FROM llm_model_usage_record`
    )) as Array<{ cnt: number }>

    await runMigration()

    const after = (await ds.query(`SELECT COUNT(1) AS cnt FROM llm_model`)) as Array<{
      cnt: number
    }>
    const afterUsage = (await ds.query(
      `SELECT COUNT(1) AS cnt FROM llm_model_usage_record`
    )) as Array<{ cnt: number }>
    expect(Number(after[0].cnt)).toBe(Number(before[0].cnt))
    expect(Number(afterUsage[0].cnt)).toBe(Number(beforeUsage[0].cnt))
  })
})
