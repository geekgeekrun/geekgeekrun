/**
 * 落库等价性基线：同一份 fixture 经 HTTP 写入端点 → 断言各表行数与关键字段。
 *
 * 旧直连实现已删除，无法再跑「旧 vs 新」；这里把主路径的 hook payload 固化成
 * `test-fixtures/persistence-write-parity.json`，作为回归基线。真实 BOSS 运行的
 * 人工对照清单见 `docs/dev/persistence-write-parity.md`。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from '../app.module.js'
import { DaemonContext } from '../runtime/daemon-context.js'
import { getDataSource, resetDataSourceForTest } from './data-source.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const fixture = JSON.parse(
  fs.readFileSync(path.resolve(here, '../../test-fixtures/persistence-write-parity.json'), 'utf-8')
) as {
  job: Record<string, unknown>
  chatStartup: { ctx: { encryptUserId: string }; opts: Record<string, unknown> }
  notSuit: { ctx: { encryptUserId: string }; opts: Record<string, unknown> }
  chatMessages: Array<Record<string, unknown>>
  llmUsage: Array<Record<string, unknown>>
  hireStatus: Record<string, unknown>
  expected: Record<string, any>
}

const TOKEN = 'parity-token'
let port = 0
let app: NestExpressApplication | null = null
let runtimeDir = ''

async function http(method: string, url: string, body?: unknown) {
  const res = await fetch(`http://127.0.0.1:${port}${url}`, {
    method,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  })
  let json: any = null
  try {
    json = await res.json()
  } catch {
    /* 空响应体 */
  }
  return { status: res.status, json }
}

async function countRows(table: string): Promise<number> {
  const ds = await getDataSource()
  const rows = await ds.query(`SELECT COUNT(1) AS cnt FROM ${table}`)
  return Number(rows[0].cnt)
}

beforeAll(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-write-parity-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  resetDataSourceForTest()

  const ctx = new DaemonContext({ token: TOKEN, version: 'parity-test' })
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
  await new Promise((resolve) => setTimeout(resolve, 500))
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

describe('落库等价性 fixture 回放', () => {
  it('写入主路径 payload 后，行数与关键字段符合基线', async () => {
    // 同一职位写两次：验证快照 upsert / ChangeLog 去重后行数不膨胀
    for (let i = 0; i < 2; i += 1) {
      expect(
        (await http('POST', '/api/records/jobs', { _jobInfo: fixture.job })).status
      ).toBeLessThan(300)
    }
    expect(
      (
        await http('POST', '/api/records/chat-startup', {
          _jobInfo: { jobInfo: (fixture.job as any).jobInfo },
          ...fixture.chatStartup
        })
      ).status
    ).toBeLessThan(300)
    expect(
      (
        await http('POST', '/api/records/not-suit', {
          _jobInfo: { jobInfo: (fixture.job as any).jobInfo },
          ...fixture.notSuit
        })
      ).status
    ).toBeLessThan(300)
    expect(
      (await http('POST', '/api/records/chat-messages', { records: fixture.chatMessages }))
        .status
    ).toBeLessThan(300)
    expect(
      (await http('POST', '/api/records/llm-usage', { records: fixture.llmUsage })).status
    ).toBeLessThan(300)
    expect(
      (await http('POST', '/api/records/hire-status', { record: fixture.hireStatus })).status
    ).toBeLessThan(300)

    const jobRows = await http('GET', '/api/records/jobLibrary?pageNo=1&pageSize=100')
    const job = (jobRows.json.data as any[]).find(
      (row) => row.encryptJobId === fixture.expected.jobLibrary.fields.encryptJobId
    )
    expect(job).toMatchObject(fixture.expected.jobLibrary.fields)

    const chatRows = await http('GET', '/api/records/autoStartChatRecord?pageNo=1&pageSize=100')
    const chat = (chatRows.json.data as any[]).find(
      (row) => row.encryptJobId === fixture.expected.chatStartup.fields.encryptJobId
    )
    expect(chat).toMatchObject(fixture.expected.chatStartup.fields)

    const markRows = await http(
      'GET',
      '/api/records/markAsNotSuitRecord?pageNo=1&pageSize=100'
    )
    const mark = (markRows.json.data as any[]).find(
      (row) => row.encryptJobId === fixture.expected.notSuit.fields.encryptJobId
    )
    expect(mark).toMatchObject(fixture.expected.notSuit.fields)
    expect(JSON.parse(mark.notSuitReasons)).toEqual(fixture.expected.notSuit.notSuitReasons)

    expect(await countRows('job_info')).toBe(fixture.expected.jobLibrary.count)
    expect(await countRows('chat_startup_log')).toBe(fixture.expected.chatStartup.count)
    expect(await countRows('mark_as_not_suit_log')).toBe(fixture.expected.notSuit.count)
    expect(await countRows('chat_message_record')).toBe(fixture.expected.chatMessages.count)
    expect(await countRows('llm_model_usage_record')).toBe(fixture.expected.llmUsage.count)

    const hire = await http(
      'GET',
      `/api/records/hire-status/${fixture.expected.hireStatus.fields.encryptJobId}`
    )
    expect(hire.status).toBe(200)
    expect(hire.json).toMatchObject(fixture.expected.hireStatus.fields)
  })
})
