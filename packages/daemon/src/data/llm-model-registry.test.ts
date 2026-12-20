import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { saveGptCompletionRequestRecord } from './persistence-write.service.js'
import { LlmModel } from '../entities/LlmModel.js'
import { LlmModelUsageRecord } from '../entities/LlmModelUsageRecord.js'
import { VLlmModelUsageRecord } from '../entities/VLlmModelUsageRecord.js'
import { getModelHashId } from '../utils/model-hash.js'

const URL = 'https://api.test.com/v1'
const MODEL = 'test-model'
const PLAIN_SECRET = 'sk-1234567890abcdef'
const MASKED_SECRET = 'sk-1***cdef'

let ds: DataSource
let dbDir: string

const baseRecord = () => ({
  providerCompleteApiUrl: URL,
  model: MODEL,
  providerApiSecret: PLAIN_SECRET,
  requestStartTime: new Date(),
  hasError: false,
  errorMessage: '',
  totalTokens: 10
})

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-llm-registry-'))
  ds = (await initDb(path.join(dbDir, 'public.db'))) as DataSource
})

afterAll(async () => {
  try {
    await ds?.destroy()
  } catch {
    /* ignore */
  }
  fs.rmSync(dbDir, { recursive: true, force: true })
})

describe('saveGptCompletionRequestRecord 的模型登记', () => {
  it('同一模型写两条用量只登记一行，密钥脱敏且哈希一致', async () => {
    await saveGptCompletionRequestRecord([{ ...baseRecord(), friendlyName: '别名A' }], ds)
    await saveGptCompletionRequestRecord([{ ...baseRecord(), friendlyName: '别名B' }], ds)

    const models = await ds.getRepository(LlmModel).find()
    expect(models).toHaveLength(1)
    expect(models[0].modelHashId).toBe(getModelHashId(URL, PLAIN_SECRET, MODEL))
    expect(models[0].providerApiSecret).toBe(MASKED_SECRET)
    expect(models[0].friendlyName).toBe('别名A')

    const usages = await ds.getRepository(LlmModelUsageRecord).find({ order: { id: 'ASC' } })
    expect(usages).toHaveLength(2)
    expect(usages[0].modelHashId).toBe(usages[1].modelHashId)
    expect(usages[0].providerApiSecret).toBe(MASKED_SECRET)
    expect(usages[1].providerApiSecret).toBe(MASKED_SECRET)

    const plaintextUsage = (await ds.query(
      `SELECT COUNT(1) AS cnt FROM llm_model_usage_record WHERE providerApiSecret = ?`,
      [PLAIN_SECRET]
    )) as Array<{ cnt: number }>
    const plaintextModel = (await ds.query(
      `SELECT COUNT(1) AS cnt FROM llm_model WHERE providerApiSecret = ?`,
      [PLAIN_SECRET]
    )) as Array<{ cnt: number }>
    expect(Number(plaintextUsage[0].cnt)).toBe(0)
    expect(Number(plaintextModel[0].cnt)).toBe(0)
  })

  it('请求体里的 id / friendlyName / 多余键不落到用量实体', async () => {
    const repo = ds.getRepository(LlmModelUsageRecord)
    const before = await repo.count()
    const existing = (await repo.find({ order: { id: 'ASC' } }))[0]

    await saveGptCompletionRequestRecord([
      { ...baseRecord(), id: existing.id, friendlyName: '不应落库', unknownField: 'x' } as never
    ], ds)

    expect(await repo.count()).toBe(before + 1)
    const rewritten = await repo.findOne({ where: { id: existing.id } })
    expect(rewritten?.id).toBe(existing.id)
    expect(rewritten?.totalTokens).toBe(10)

    const rows = (await ds.query(`SELECT * FROM llm_model_usage_record`)) as Array<
      Record<string, unknown>
    >
    expect(rows.every((row) => !('friendlyName' in row))).toBe(true)
    expect(rows.every((row) => !('unknownField' in row))).toBe(true)
  })

  it('视图联表返回模型维度；未登记的用量行模型列为 NULL', async () => {
    const rows = await ds.getRepository(VLlmModelUsageRecord).find({ order: { id: 'ASC' } })
    expect(rows.length).toBeGreaterThanOrEqual(3)
    expect(rows[0]).toMatchObject({
      providerCompleteApiUrl: URL,
      model: MODEL,
      providerApiSecret: MASKED_SECRET,
      friendlyName: '别名A'
    })
    expect(rows[0].requestStartTime).toBeTruthy()

    await ds.query(
      `INSERT INTO llm_model_usage_record
        (providerCompleteApiUrl, model, providerApiSecret, requestStartTime, hasError, errorMessage, modelHashId)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      ['https://api.orphan.com/v1', 'orphan-model', null, new Date().toISOString(), 0, '']
    )
    const orphanRows = (await ds.query(
      `SELECT id FROM llm_model_usage_record WHERE modelHashId IS NULL ORDER BY id DESC LIMIT 1`
    )) as Array<{ id: number }>
    const orphan = await ds.getRepository(VLlmModelUsageRecord).findOne({
      where: { id: orphanRows[0].id } as never
    })
    expect(orphan).toBeTruthy()
    expect(orphan?.providerCompleteApiUrl).toBeNull()
    expect(orphan?.providerApiSecret).toBeNull()
  })
})
