/**
 * RecordsController 端到端验证——NestJS + fetch，走 HTTP 完整链路。
 *
 * 覆盖：controller → persistence-write.service → TypeORM DataSource → SQLite
 * 每一环都走真实现，不 mock。
 *
 * 注意：saveJobInfoFromRecommendPage / saveChatStartupRecord / saveMarkAsNotSuitRecord
 * 这三个牵涉 BossInfo+CompanyInfo+JobInfo 三表联动 + ChangeLog 去重比对，
 * payload 必须完全匹配旧 sqlite-plugin hook 的数据格式（字段名、嵌套层级）。
 * 这部分的正确性由 equivalence.test.ts（直调 service 层）保证，e2e 不重复测。
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import { AppModule } from '../app.module.js'
import { DaemonContext } from '../runtime/daemon-context.js'
import { getDataSource, resetDataSourceForTest } from './data-source.js'
import { SalaryType } from '../enums.js'

const TOKEN = 'test-token'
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
  try { json = await res.json() } catch { /* 空响应体 */ }
  return { status: res.status, json, text: await res.text().catch(() => '') }
}

beforeAll(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-records-e2e-'))
  process.env.GEEKGEEKRUN_HOME = runtimeDir
  resetDataSourceForTest()

  const ctx = new DaemonContext({ token: TOKEN, version: 'e2e-test' })
  app = await NestFactory.create<NestExpressApplication>(AppModule.register(ctx), { logger: false })
  await app.listen(0, '127.0.0.1')
  port = Number((await app.getUrl()).split(':').pop())
})

afterAll(async () => {
  // 先关 HTTP，再关 DB，最后删文件——Windows 上顺序和延迟都重要
  const httpClose = app?.close()
  app = null
  const ds = await getDataSource().catch(() => null)
  await ds?.destroy().catch(() => {})
  resetDataSourceForTest()
  await httpClose
  await new Promise((r) => setTimeout(r, 500))
  fs.rmSync(runtimeDir, { recursive: true, force: true })
})

// ─── 不合适：全部原因 + 筛选条件快照 ────────────────────────────────

describe('POST /api/records/not-suit → 原因数组与筛选条件快照', () => {
  it('写入全部原因，并把条件快照关联回查询结果；相同内容只建一份快照', async () => {
    const jobId = `job-snapshot-${Date.now()}`
    const filterConditions = {
      schemaVersion: 1,
      city: { values: ['北京', '上海'] },
      salary: { low: 20, high: 35, enabled: true }
    }

    const write = (conditions: unknown) =>
      http('POST', '/api/records/not-suit', {
        _jobInfo: { jobInfo: { encryptId: jobId } },
        ctx: { encryptUserId: 'user-snapshot' },
        opts: {
          markReason: 1,
          notSuitReasons: [1, 4, 6],
          filterConditions: conditions
        }
      })

    expect([200, 201]).toContain((await write(filterConditions)).status)
    // 键序不同、语义相同 —— 应当命中同一份快照
    const second = await write({
      salary: { enabled: true, low: 20, high: 35 },
      city: { values: ['北京', '上海'] },
      schemaVersion: 1
    })
    expect([200, 201]).toContain(second.status)

    const { status, json } = await http(
      'GET',
      '/api/records/markAsNotSuitRecord?pageNo=1&pageSize=100'
    )
    expect(status).toBe(200)
    const records = (json.data as any[]).filter(
      (it) => it.filterConditionSnapshotId !== null && it.filterConditionSnapshotId !== undefined
    )
    expect(records).toHaveLength(2)

    const snapshotId = records[0].filterConditionSnapshotId as string
    expect(snapshotId).toMatch(/^[0-9a-f]{64}$/)
    expect(records[1].filterConditionSnapshotId).toBe(snapshotId)

    for (const record of records) {
      expect(JSON.parse(record.notSuitReasons)).toEqual([1, 4, 6])
      expect(JSON.parse(record.filterConditionContent)).toEqual({
        city: { values: ['北京', '上海'] },
        salary: { enabled: true, high: 35, low: 20 },
        schemaVersion: 1
      })
    }

    // 快照表按内容去重：两次写入只留一行
    const ds = await getDataSource()
    const snapshots = await ds.query(
      'SELECT COUNT(1) AS cnt FROM filter_condition_snapshot WHERE id = ?',
      [snapshotId]
    )
    expect(Number(snapshots[0].cnt)).toBe(1)
  })
})

// ─── hire-status 写入 + 查询 ───────────────────────────────────────

describe('POST /api/records/hire-status → GET /api/records/hire-status/:encryptJobId', () => {
  it('完整链路：写入 → 查出', async () => {
    const jobId = `job-${Date.now()}`
    const record = { encryptJobId: jobId, hireStatus: 1, lastSeenDate: new Date().toISOString() }
    const { status } = await http('POST', '/api/records/hire-status', { record })
    expect([200, 201]).toContain(status)

    const { status: s2, json } = await http('GET', `/api/records/hire-status/${jobId}`)
    expect(s2).toBe(200)
    expect(json).not.toBeNull()
    expect(json.encryptJobId).toBe(jobId)
    expect(json.hireStatus).toBe(1)
  })

  it('查不存在的 id 返回 null', async () => {
    const { status, json } = await http('GET', '/api/records/hire-status/does-not-exist')
    expect(status).toBe(200)
    expect(json).toBeNull()
  })
})

// ─── jobs 写入 → jobLibrary 视图查询（五种计薪方式） ────────────────

describe('POST /api/records/jobs → GET /api/records/jobLibrary', () => {
  const cases = [
    {
      suffix: 'month-k',
      salaryDesc: '20-35K',
      type: SalaryType.MONTH_K,
      low: 20,
      high: 35,
      month: null
    },
    {
      suffix: 'month-k-14',
      salaryDesc: '20-35K·14薪',
      type: SalaryType.MONTH_K,
      low: 20,
      high: 35,
      month: 14
    },
    {
      suffix: 'month-yuan',
      salaryDesc: '10000-15000元/月',
      type: SalaryType.MONTH_YUAN,
      low: 10000,
      high: 15000,
      month: null
    },
    {
      suffix: 'week-yuan',
      salaryDesc: '1000-1200元/周',
      type: SalaryType.WEEK_YUAN,
      low: 1000,
      high: 1200,
      month: null
    },
    {
      suffix: 'day-yuan',
      salaryDesc: '1000-1200元/天',
      type: SalaryType.DAY_YUAN,
      low: 1000,
      high: 1200,
      month: null
    },
    {
      suffix: 'hour-yuan',
      salaryDesc: '100-500元/时',
      type: SalaryType.HOUR_YUAN,
      low: 100,
      high: 500,
      month: null
    }
  ]

  it('写入五种计薪方式的职位后，jobLibrary 返回类型、区间、月数与原文', async () => {
    const runId = `${Date.now()}`
    const jobIds: string[] = []

    for (const item of cases) {
      const id = `${item.suffix}-${runId}`
      jobIds.push(`job-${id}`)
      const { status } = await http('POST', '/api/records/jobs', {
        _jobInfo: {
          bossInfo: {
            name: '王五',
            title: 'HR',
            activeTimeDesc: '今日活跃',
            __ggr_encryptBrandId: `brand-${id}`
          },
          brandComInfo: {
            encryptBrandId: `brand-${id}`,
            brandName: `公司-${id}`,
            customerBrandName: `公司-${id}`,
            industryName: '互联网',
            stageName: '不需要融资',
            scaleName: '100-499人',
            labels: []
          },
          jobInfo: {
            encryptId: `job-${id}`,
            encryptUserId: `boss-${id}`,
            jobName: '前端工程师',
            positionName: '前端开发',
            salaryDesc: item.salaryDesc,
            experienceName: '1-3年',
            degreeName: '本科',
            address: '杭州',
            postDescription: '负责前端开发'
          }
        }
      })
      expect([200, 201], item.suffix).toContain(status)
    }

    const { status, json } = await http(
      'GET',
      '/api/records/jobLibrary?pageNo=1&pageSize=100'
    )
    expect(status).toBe(200)
    const rows = (json.data as any[]).filter((row) => jobIds.includes(row.encryptJobId))
    expect(rows).toHaveLength(cases.length)

    for (const item of cases) {
      const jobId = `job-${item.suffix}-${runId}`
      const row = rows.find((it) => it.encryptJobId === jobId)
      expect(row, jobId).toBeTruthy()
      expect(row.salaryType).toBe(item.type)
      expect(row.salaryLow).toBe(item.low)
      expect(row.salaryHigh).toBe(item.high)
      expect(row.salaryMonth).toBe(item.month)
      expect(row.salaryDesc).toBe(item.salaryDesc)
    }
  })
})

// ─── chat/mark 视图实际行带出薪资字段 ──────────────────────────────
describe('开聊/标记记录视图含计薪类型与原文', () => {
  it('写入元/周职位后，两个记录视图都返回 salaryType/salaryDesc', async () => {
    const id = `job-view-salary-${Date.now()}`
    const brand = `brand-${id}`
    const { status } = await http('POST', '/api/records/jobs', {
      _jobInfo: {
        bossInfo: {
          name: '王五',
          title: 'HR',
          activeTimeDesc: '今日活跃',
          __ggr_encryptBrandId: brand
        },
        brandComInfo: {
          encryptBrandId: brand,
          brandName: '视图测试公司',
          customerBrandName: '视图测试公司',
          industryName: '互联网',
          stageName: '不需要融资',
          scaleName: '100-499人',
          labels: []
        },
        jobInfo: {
          encryptId: id,
          encryptUserId: `boss-${id}`,
          jobName: '前端工程师',
          positionName: '前端开发',
          salaryDesc: '1000-1200元/周',
          experienceName: '1-3年',
          degreeName: '本科',
          address: '杭州',
          postDescription: '视图薪资字段测试'
        }
      }
    })
    expect([200, 201]).toContain(status)

    const chat = await http('POST', '/api/records/chat-startup', {
      _jobInfo: { jobInfo: { encryptId: id } },
      ctx: { encryptUserId: 'user-view-salary' },
      opts: {}
    })
    expect([200, 201]).toContain(chat.status)
    const mark = await http('POST', '/api/records/not-suit', {
      _jobInfo: { jobInfo: { encryptId: id } },
      ctx: { encryptUserId: 'user-view-salary' },
      opts: { markReason: 1 }
    })
    expect([200, 201]).toContain(mark.status)

    const chatRows = await http('GET', '/api/records/autoStartChatRecord?pageNo=1&pageSize=100')
    const markRows = await http('GET', '/api/records/markAsNotSuitRecord?pageNo=1&pageSize=100')
    const chatRow = (chatRows.json.data as any[]).find((row) => row.encryptJobId === id)
    const markRow = (markRows.json.data as any[]).find((row) => row.encryptJobId === id)
    expect(chatRow).toMatchObject({ salaryType: 3, salaryDesc: '1000-1200元/周' })
    expect(markRow).toMatchObject({ salaryType: 3, salaryDesc: '1000-1200元/周' })
  })
})

// ─── chat-messages 批量写入 ────────────────────────────────────────

describe('POST /api/records/chat-messages', () => {
  it('批量写入两条消息', async () => {
    const records = [
      {
        encryptFromUserId: 'user-A',
        encryptToUserId: 'user-B',
        time: new Date().toISOString(),
        type: 'text', style: 'sent', text: '你好'
      },
      {
        encryptFromUserId: 'user-B',
        encryptToUserId: 'user-A',
        time: new Date().toISOString(),
        type: 'text', style: 'received', text: '你好！'
      }
    ]
    const { status } = await http('POST', '/api/records/chat-messages', { records })
    expect([200, 201]).toContain(status)
  })
})

// ─── llm-usage 批量写入 ────────────────────────────────────────────

describe('POST /api/records/llm-usage', () => {
  it('批量写入 LLM 用量记录（所有 NOT NULL 字段都要给）', async () => {
    const records = [{
      providerCompleteApiUrl: 'https://api.test.com/v1',
      model: 'test-model',
      requestStartTime: new Date().toISOString(),
      totalTokens: 150,
      hasError: false,
      errorMessage: ''
    }]
    const { status } = await http('POST', '/api/records/llm-usage', { records })
    expect([200, 201]).toContain(status)
  })
})

// ─── AI 匹配记录 ───────────────────────────────────────────────────

describe('POST /api/records/ai-match → AI 匹配记录', () => {
  it('保存评分/见解/理由/深度思考并返回自增 id', async () => {
    const jobId = `job-ai-${Date.now()}`
    const { status, json } = await http('POST', '/api/records/ai-match', {
      record: {
        encryptJobId: jobId,
        matchScore: 87,
        explain: '技术栈匹配',
        reason: '符合要求',
        thinkingContent: '先看城市，再看薪资'
      }
    })
    expect([200, 201]).toContain(status)
    expect(typeof json.id).toBe('number')

    const ds = await getDataSource()
    const rows = await ds.query('SELECT * FROM ai_match_record WHERE id = ?', [json.id])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      encryptJobId: jobId,
      matchScore: 87,
      explain: '技术栈匹配',
      reason: '符合要求',
      thinkingContent: '先看城市，再看薪资'
    })
    expect(rows[0].date).toBeTruthy()
  })

  it('encryptJobId 为空 → 400', async () => {
    const { status } = await http('POST', '/api/records/ai-match', {
      record: { matchScore: 50 }
    })
    expect(status).toBe(400)
  })
})

describe('开聊/标记记录通过视图带出匹配方式与 AI 记录 id', () => {
  it('chat-startup 与 not-suit 写入后视图可查', async () => {
    const jobId = `job-link-${Date.now()}`
    const chatAi = await http('POST', '/api/records/ai-match', {
      record: { encryptJobId: jobId, matchScore: 66, explain: '可以聊聊' }
    })
    const markAi = await http('POST', '/api/records/ai-match', {
      record: { encryptJobId: jobId, matchScore: 10, reason: '城市不符' }
    })
    expect([200, 201]).toContain(chatAi.status)
    expect([200, 201]).toContain(markAi.status)

    const chat = await http('POST', '/api/records/chat-startup', {
      _jobInfo: { jobInfo: { encryptId: jobId } },
      ctx: { encryptUserId: 'user-link' },
      opts: { matchMethod: 2, aiMatchRecordId: chatAi.json.id }
    })
    expect([200, 201]).toContain(chat.status)

    const mark = await http('POST', '/api/records/not-suit', {
      _jobInfo: { jobInfo: { encryptId: jobId } },
      ctx: { encryptUserId: 'user-link' },
      opts: { markReason: 1, matchMethod: 2, aiMatchRecordId: markAi.json.id }
    })
    expect([200, 201]).toContain(mark.status)

    const ds = await getDataSource()
    const chatRows = await ds.getRepository('VChatStartupLog').find({
      where: { aiMatchRecordId: chatAi.json.id } as never
    })
    expect(chatRows).toHaveLength(1)
    expect((chatRows[0] as unknown as Record<string, unknown>).matchMethod).toBe(2)

    const markRows = await ds.getRepository('VMarkAsNotSuitLog').find({
      where: { aiMatchRecordId: markAi.json.id } as never
    })
    expect(markRows).toHaveLength(1)
    expect((markRows[0] as unknown as Record<string, unknown>).matchMethod).toBe(2)
  })
})

// ─── AccessGuard 鉴权 ──────────────────────────────────────────────

describe('AccessGuard 拦截', () => {
  it('无令牌 → 401', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/records/hire-status/job-x`)
    expect(res.status).toBe(401)
  })

  it('错误令牌 → 401 或 403', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/records/hire-status/job-x`, {
      headers: { Authorization: 'Bearer wrong-token' }
    })
    expect([401, 403]).toContain(res.status)
  })
})

// ─── 入参校验 ──────────────────────────────────────────────────────

/**
 * 畸形请求体应当被端点以 400 拒绝，而不是一路穿到 TypeORM 再炸成 500。
 *
 * 这些端点此前一律是 `@Body() body: any`：缺字段、类型不对都要等到 ORM 层才失败，
 * 对调用方而言只看到「Internal server error」，毫无指向。
 */
describe('写入端点的入参校验', () => {
  const cases: Array<[string, string, unknown]> = [
    ['jobs 缺 _jobInfo', '/api/records/jobs', {}],
    ['jobs 的 _jobInfo 不是对象', '/api/records/jobs', { _jobInfo: 'nope' }],
    ['chat-startup 缺 _jobInfo', '/api/records/chat-startup', { ctx: {} }],
    ['not-suit 的 _jobInfo 是数组', '/api/records/not-suit', { _jobInfo: [] }],
    ['user-info 缺 userInfo', '/api/records/user-info', {}],
    ['chat-messages 的 records 不是数组', '/api/records/chat-messages', { records: {} }],
    ['llm-usage 缺 records', '/api/records/llm-usage', {}],
    ['hire-status 缺 record', '/api/records/hire-status', {}],
    ['ai-match 缺 record', '/api/records/ai-match', {}]
  ]

  for (const [name, url, body] of cases) {
    it(`${name} → 400`, async () => {
      const { status } = await http('POST', url, body)
      expect(status).toBe(400)
    })
  }
})
