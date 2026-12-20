import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from '../app.module.js'
import { DaemonContext } from '../runtime/daemon-context.js'
import { getDataSource, resetDataSourceForTest } from './data-source.js'

const TOKEN = 'ai-filter-cache-token'
let app: NestExpressApplication | null = null
let port = 0
let runtimeDir = ''

async function http(method: string, url: string, body?: unknown, token = TOKEN) {
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    // 空响应体
  }
  return { status: res.status, json }
}

function entry(cacheKey: string, overrides: Record<string, unknown> = {}) {
  return {
    cacheKey,
    stage: 'list',
    promptHash: 'prompt-hash',
    model: 'model-a',
    encryptJobId: `job-${cacheKey}`,
    jobHash: `job-hash-${cacheKey}`,
    decisionJson: JSON.stringify({ status: 'match', matchScore: 88 }),
    ...overrides
  }
}

beforeAll(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-ai-filter-cache-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  resetDataSourceForTest()
  const ctx = new DaemonContext({ token: TOKEN, version: 'e2e-test' })
  app = await NestFactory.create<NestExpressApplication>(AppModule.register(ctx), { logger: false })
  await app.listen(0, '127.0.0.1')
  port = Number((await app.getUrl()).split(':').pop())
})

afterAll(async () => {
  const httpClose = app?.close()
  app = null
  const ds = await getDataSource().catch(() => null)
  await ds?.destroy().catch(() => {})
  resetDataSourceForTest()
  await httpClose
  await new Promise((resolve) => setTimeout(resolve, 300))
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

describe('AI 验证缓存 HTTP 端点', () => {
  it('缺少令牌时拒绝访问', async () => {
    const result = await http('POST', '/api/filter-verification/cache/batch-get', { keys: [] }, '')
    expect(result.status).toBe(401)
  })

  it('写入后可按 key 批量读取，重复写入只保留一行', async () => {
    const first = await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [entry('k1')]
    })
    expect([200, 201]).toContain(first.status)
    expect(first.json.upserted).toBe(1)

    const second = await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [
        entry('k1', {
          decisionJson: JSON.stringify({ status: 'mismatch', matchScore: 20 })
        })
      ]
    })
    expect(second.json.upserted).toBe(1)

    const got = await http('POST', '/api/filter-verification/cache/batch-get', {
      keys: ['k1', 'missing']
    })
    expect(got.status).toBe(200)
    expect(got.json.entries).toHaveLength(1)
    expect(JSON.parse(got.json.entries[0].decisionJson)).toEqual({
      status: 'mismatch',
      matchScore: 20
    })
    const ds = await getDataSource()
    const rows = await ds.query('SELECT COUNT(1) AS cnt FROM ai_filter_verification_cache')
    expect(Number(rows[0].cnt)).toBe(1)
  })

  it('服务端再次清洗判定字段，思考内容与密钥不入库', async () => {
    await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [
        entry('k2', {
          decisionJson: JSON.stringify({
            status: 'match',
            matchScore: 90,
            thinkingContent: 'private',
            providerApiSecret: 'secret'
          })
        })
      ]
    })
    const got = await http('POST', '/api/filter-verification/cache/batch-get', {
      keys: ['k2']
    })
    expect(got.json.entries[0].decisionJson).not.toContain('private')
    expect(got.json.entries[0].decisionJson).not.toContain('secret')
  })

  it('非法 stage 与非法 JSON 返回 400', async () => {
    const badStage = await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [entry('k3', { stage: 'other' })]
    })
    expect(badStage.status).toBe(400)
    const badJson = await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [entry('k3', { decisionJson: '{oops' })]
    })
    expect(badJson.status).toBe(400)
  })

  it('touch 与 prune 端点可用', async () => {
    await http('POST', '/api/filter-verification/cache/upsert', {
      entries: [entry('k4')]
    })
    const touched = await http('POST', '/api/filter-verification/cache/touch', { keys: ['k4'] })
    expect(touched.status).toBe(200)
    expect(touched.json.touched).toBe(1)
    const pruned = await http('POST', '/api/filter-verification/cache/prune', {})
    expect(pruned.status).toBe(200)
    expect(typeof pruned.json.deleted).toBe('number')
  })

  it('缓存读写不产生业务记录', async () => {
    const ds = await getDataSource()
    const chatCount = await ds.query('SELECT COUNT(1) AS cnt FROM chat_startup_log')
    const markCount = await ds.query('SELECT COUNT(1) AS cnt FROM mark_as_not_suit_log')
    expect(Number(chatCount[0].cnt)).toBe(0)
    expect(Number(markCount[0].cnt)).toBe(0)
  })
})
