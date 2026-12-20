import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import {
  saveAiMatchRecord,
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord
} from './persistence-write.service.js'
import { ChatStartupLog } from '../entities/ChatStartupLog.js'
import { MarkAsNotSuitLog } from '../entities/MarkAsNotSuitLog.js'
import { AiMatchRecord } from '../entities/AiMatchRecord.js'
import { JobMatchMethod } from '../enums.js'

/**
 * 写入端点只接受白名单字段。
 *
 * 由来：迁成 HTTP 端点时，`saveChatStartupRecord` 把旧实现的「解构默认值列死字段」
 * 改成了 `Object.assign(log, { ..., ...opts })`，而 `opts` 直接来自请求体
 * （`records.controller` 的 `@Body() body: any`，无 DTO 校验）。任意键都会落到
 * TypeORM 实体上，其中 `id` 会把 `save()` 从 INSERT 变成对既有行的 UPDATE。
 *
 * 这组用例锁住「多余字段不得进入实体」，两个写入函数都要覆盖——它们本就该一致。
 */

let dataSource: DataSource
let dbDir: string

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-whitelist-'))
  dataSource = (await initDb(path.join(dbDir, 'public.db'))) as DataSource
})

afterAll(async () => {
  try {
    await dataSource?.destroy()
  } catch {
    /* ignore */
  }
  fs.rmSync(dbDir, { recursive: true, force: true })
})

const jobInfo = (encryptId: string) => ({ jobInfo: { encryptId } })

describe('saveChatStartupRecord 的字段白名单', () => {
  it('opts 里的多余字段不会落到实体上', async () => {
    await saveChatStartupRecord(
      jobInfo('job-extra'),
      { encryptUserId: 'user-1' },
      { chatStartupFrom: 'test', someUnknownField: 'x' } as never,
      dataSource
    )
    const row = await dataSource
      .getRepository(ChatStartupLog)
      .findOne({ where: { encryptJobId: 'job-extra' } })
    expect(row).toBeTruthy()
    expect((row as unknown as Record<string, unknown>).someUnknownField).toBeUndefined()
  })

  it('opts.id 不能改写既有行——必须落成新增，而不是 UPDATE', async () => {
    const repo = dataSource.getRepository(ChatStartupLog)

    await saveChatStartupRecord(jobInfo('job-victim'), { encryptUserId: 'user-1' }, {}, dataSource)
    const victim = await repo.findOne({ where: { encryptJobId: 'job-victim' } })
    expect(victim).toBeTruthy()
    const victimId = (victim as unknown as { id: number }).id

    const before = await repo.count()

    // 攻击面：请求体里塞一个已存在的主键
    await saveChatStartupRecord(
      jobInfo('job-attacker'),
      { encryptUserId: 'user-2' },
      { id: victimId } as never,
      dataSource
    )

    const after = await repo.count()
    expect(after, '应当是新增一行，而不是改写既有行').toBe(before + 1)

    const victimAfter = await repo.findOne({ where: { id: victimId } as never })
    expect(
      (victimAfter as unknown as { encryptJobId: string }).encryptJobId,
      '既有行 MUST NOT 被改写'
    ).toBe('job-victim')
  })
})

describe('saveMarkAsNotSuitRecord 的字段白名单', () => {
  it('opts 里的多余字段同样不会落到实体上', async () => {
    await saveMarkAsNotSuitRecord(
      jobInfo('mark-extra'),
      { encryptUserId: 'user-1' },
      { markFrom: 'test', someUnknownField: 'x' } as never,
      dataSource
    )
    const row = await dataSource
      .getRepository('MarkAsNotSuitLog')
      .findOne({ where: { encryptJobId: 'mark-extra' } })
    expect(row).toBeTruthy()
    expect((row as Record<string, unknown>).someUnknownField).toBeUndefined()
  })
})

// ─── AI 匹配记录与匹配方式 ─────────────────────────────────────────

describe('AI 匹配记录与匹配方式落库', () => {
  it('开聊记录保存 matchMethod 与 aiMatchRecordId', async () => {
    await saveChatStartupRecord(
      jobInfo('chat-ai'),
      { encryptUserId: 'user-1' },
      { matchMethod: JobMatchMethod.AI, aiMatchRecordId: 42 },
      dataSource
    )
    const row = await dataSource
      .getRepository(ChatStartupLog)
      .findOne({ where: { encryptJobId: 'chat-ai' } })
    expect(row?.matchMethod).toBe(JobMatchMethod.AI)
    expect(row?.aiMatchRecordId).toBe(42)

    // 视图在迁移里被重建过；新增列必须能从查询视图读到
    const viewRows = await dataSource
      .getRepository('VChatStartupLog')
      .find({ where: { aiMatchRecordId: 42 } as never })
    expect(viewRows).toHaveLength(1)
    expect((viewRows[0] as Record<string, unknown>).matchMethod).toBe(JobMatchMethod.AI)
  })

  it('标记记录保存 matchMethod 与 aiMatchRecordId', async () => {
    await saveMarkAsNotSuitRecord(
      jobInfo('mark-ai'),
      { encryptUserId: 'user-1' },
      {
        markFrom: 'test',
        markReason: 1,
        matchMethod: JobMatchMethod.STRING_OR_REGEX,
        aiMatchRecordId: 7
      },
      dataSource
    )
    const row = await dataSource
      .getRepository(MarkAsNotSuitLog)
      .findOne({ where: { encryptJobId: 'mark-ai' } })
    expect(row?.matchMethod).toBe(JobMatchMethod.STRING_OR_REGEX)
    expect(row?.aiMatchRecordId).toBe(7)

    const viewRows = await dataSource
      .getRepository('VMarkAsNotSuitLog')
      .find({ where: { aiMatchRecordId: 7 } as never })
    expect(viewRows).toHaveLength(1)
    expect((viewRows[0] as Record<string, unknown>).matchMethod).toBe(
      JobMatchMethod.STRING_OR_REGEX
    )
  })

  it('AI 记录保存全部字段并返回自增 id', async () => {
    const saved = await saveAiMatchRecord(
      {
        encryptJobId: '  job-ai-record  ',
        matchScore: 87.6,
        explain: '  技术栈匹配  ',
        reason: '符合要求',
        thinkingContent: '  先看城市  '
      },
      dataSource
    )
    expect(saved.id).toBeGreaterThan(0)
    expect(saved.date).toBeInstanceOf(Date)

    const row = await dataSource
      .getRepository(AiMatchRecord)
      .findOne({ where: { id: saved.id } })
    expect(row).toMatchObject({
      encryptJobId: 'job-ai-record',
      matchScore: 88,
      explain: '技术栈匹配',
      reason: '符合要求',
      thinkingContent: '先看城市'
    })
    expect(row?.date).toBeInstanceOf(Date)
  })

  it('评分收敛到 0-100，非法评分记 -1，空文本存 NULL', async () => {
    const low = await saveAiMatchRecord(
      { encryptJobId: 'job-low', matchScore: -5, explain: '   ' },
      dataSource
    )
    expect(low.matchScore).toBe(-1)

    const high = await saveAiMatchRecord(
      { encryptJobId: 'job-high', matchScore: 150 },
      dataSource
    )
    expect(high.matchScore).toBe(100)

    const row = await dataSource
      .getRepository(AiMatchRecord)
      .findOne({ where: { id: low.id } })
    expect(row?.explain ?? null).toBeNull()
    expect(row?.reason ?? null).toBeNull()
    expect(row?.thinkingContent ?? null).toBeNull()
  })

  it('缺 encryptJobId 抛错', async () => {
    await expect(
      saveAiMatchRecord({ encryptJobId: '   ' }, dataSource)
    ).rejects.toThrow(/encryptJobId/)
  })
})
