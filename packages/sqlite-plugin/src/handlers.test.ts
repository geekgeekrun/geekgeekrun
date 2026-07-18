import 'reflect-metadata'
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import type { DataSource } from 'typeorm'
import { createDb } from '../test/test-helpers'
import {
  saveJobInfoFromRecommendPage,
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord,
  saveChatMessageRecord,
  saveGptCompletionRequestRecord,
  getNotSuitMarkRecordsInLastSomeDays,
  getChatStartupRecordsInLastSomeDays,
  getBossIdsByJobIds,
  saveJobHireStatusRecord,
  getJobHireStatusRecord,
} from './handlers'
import { BossInfo } from './entity/BossInfo'
import { CompanyInfo } from './entity/CompanyInfo'
import { JobInfo } from './entity/JobInfo'
import { BossInfoChangeLog } from './entity/BossInfoChangeLog'
import { CompanyInfoChangeLog } from './entity/CompanyInfoChangeLog'
import { JobInfoChangeLog } from './entity/JobInfoChangeLog'
import { BossActiveStatusRecord } from './entity/BossActiveStatusRecord'
import { ChatStartupLog } from './entity/ChatStartupLog'
import { MarkAsNotSuitLog } from './entity/MarkAsNotSuitLog'
import { ChatMessageRecord } from './entity/ChatMessageRecord'
import { LlmModelUsageRecord } from './entity/LlmModelUsageRecord'
import { JobHireStatusRecord } from './entity/JobHireStatusRecord'
import { JobHireStatus, JobSource, MarkAsNotSuitReason } from './enums'

// deep clone so mutations inside the handler (e.g. __ggr_* keys) don't leak
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o))

function makePayload(overrides: Record<string, any> = {}) {
  const base = {
    bossInfo: {
      name: 'Alice',
      title: 'HR Manager',
      brandName: 'BrandX',
      activeTimeDesc: '刚刚活跃',
    },
    brandComInfo: {
      encryptBrandId: 'C1',
      brandName: 'BrandX',
      customerBrandName: 'BrandX Corp',
      industryName: '互联网',
      stageName: 'A轮',
      scaleName: '100-499人',
      stage: 'A',
      scale: 'S',
      industry: 'IT',
      introduce: 'a great company',
      labels: ['label-a', 'label-b'],
    },
    jobInfo: {
      encryptId: 'J1',
      encryptUserId: 'B1',
      jobName: 'Backend Engineer',
      positionName: 'Backend',
      locationName: '上海',
      experienceName: '3-5年',
      degreeName: '本科',
      salaryDesc: '20-40K·15薪',
      payTypeDesc: '月薪',
      address: '上海市某某路',
      jobStatusDesc: '招聘中',
      postDescription: 'Do backend work.\n\nGreat team.',
      showSkills: ['Node', 'TypeScript'],
      invalidStatus: false,
    },
  }
  return clone({
    ...base,
    ...overrides,
    bossInfo: { ...base.bossInfo, ...(overrides.bossInfo ?? {}) },
    brandComInfo: { ...base.brandComInfo, ...(overrides.brandComInfo ?? {}) },
    jobInfo: { ...base.jobInfo, ...(overrides.jobInfo ?? {}) },
  })
}

let ds: DataSource
beforeEach(async () => {
  ds = await createDb(':memory:')
})
afterEach(async () => {
  if (ds?.isInitialized) await ds.destroy()
})

describe('saveJobInfoFromRecommendPage', () => {
  it('first save writes entity rows and one change-log per entity, applying parsers', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())

    const boss = await ds.getRepository(BossInfo).findOneByOrFail({ encryptBossId: 'B1' })
    expect(boss.name).toBe('Alice')
    expect(boss.title).toBe('HR Manager')
    expect(boss.encryptCompanyId).toBe('C1')

    const company = await ds
      .getRepository(CompanyInfo)
      .findOneByOrFail({ encryptCompanyId: 'C1' })
    expect(company.brandName).toBe('BrandX')
    expect(company.name).toBe('BrandX Corp')
    // parseCompanyScale('100-499人')
    expect(company.scaleLow).toBe(100)
    expect(company.scaleHigh).toBe(499)

    const job = await ds.getRepository(JobInfo).findOneByOrFail({ encryptJobId: 'J1' })
    // parseSalary('20-40K·15薪')
    expect(job.salaryLow).toBe(20)
    expect(job.salaryHigh).toBe(40)
    expect(job.salaryMonth).toBe(15)
    expect(job.encryptBossId).toBe('B1')
    expect(job.encryptCompanyId).toBe('C1')

    expect(await ds.getRepository(BossInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(CompanyInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(BossActiveStatusRecord).count()).toBe(1)
  })

  it('identical re-save is deduped: no new change-logs, active status row reused', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    await saveJobInfoFromRecommendPage(ds, makePayload())

    expect(await ds.getRepository(BossInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(CompanyInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(1)
    // same activeTimeDesc -> id reused (single row)
    expect(await ds.getRepository(BossActiveStatusRecord).count()).toBe(1)
    // entity tables still hold one row (upsert)
    expect(await ds.getRepository(BossInfo).count()).toBe(1)
    expect(await ds.getRepository(JobInfo).count()).toBe(1)
  })

  it('changing a tracked boss field appends a new boss change-log', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    await saveJobInfoFromRecommendPage(ds, makePayload({ bossInfo: { name: 'Bob' } }))

    expect(await ds.getRepository(BossInfoChangeLog).count()).toBe(2)
    // company & job unchanged -> still 1
    expect(await ds.getRepository(CompanyInfoChangeLog).count()).toBe(1)
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(1)
  })

  it('company label reordering is not a change, but a label value change is', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    // reordered labels -> sorted-join equal -> no new log
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ brandComInfo: { labels: ['label-b', 'label-a'] } })
    )
    expect(await ds.getRepository(CompanyInfoChangeLog).count()).toBe(1)

    // actually different label -> new log
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ brandComInfo: { labels: ['label-a', 'label-c'] } })
    )
    expect(await ds.getRepository(CompanyInfoChangeLog).count()).toBe(2)
  })

  it('postDescription whitespace-only change is normalized (no new job log); real change appends', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    // only whitespace differs -> cleanMultiLineTextForCompare makes them equal
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ jobInfo: { postDescription: '  Do backend work.\n\n\n   Great team.   ' } })
    )
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(1)

    // a real content change -> new log
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ jobInfo: { postDescription: 'Completely different description.' } })
    )
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(2)
  })

  it('job showSkills reordering is not a change', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ jobInfo: { showSkills: ['TypeScript', 'Node'] } })
    )
    expect(await ds.getRepository(JobInfoChangeLog).count()).toBe(1)
  })

  it('a different boss active status inserts a second status row', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ bossInfo: { activeTimeDesc: '5分钟前活跃' } })
    )
    expect(await ds.getRepository(BossActiveStatusRecord).count()).toBe(2)
  })
})

describe('saveChatStartupRecord', () => {
  it('persists a chat startup log with provided metadata', async () => {
    await saveChatStartupRecord(
      ds,
      makePayload(),
      { encryptUserId: 'U1' },
      { autoStartupChatRecordId: 7, chatStartupFrom: 1, jobSource: JobSource.recommend }
    )
    const row = await ds.getRepository(ChatStartupLog).findOneByOrFail({ encryptJobId: 'J1' })
    expect(row.encryptCurrentUserId).toBe('U1')
    expect(row.autoStartupChatRecordId).toBe(7)
    expect(row.chatStartupFrom).toBe(1)
    expect(row.jobSource).toBe(JobSource.recommend)
  })

  it('works with default (empty) options object', async () => {
    await saveChatStartupRecord(ds, makePayload(), { encryptUserId: 'U2' })
    const row = await ds.getRepository(ChatStartupLog).findOneByOrFail({ encryptCurrentUserId: 'U2' })
    expect(row.encryptJobId).toBe('J1')
  })
})

describe('saveMarkAsNotSuitRecord', () => {
  it('persists a mark log, JSON-stringifying extInfo', async () => {
    await saveMarkAsNotSuitRecord(
      ds,
      makePayload(),
      { encryptUserId: 'U1' },
      { markReason: MarkAsNotSuitReason.JOB_NOT_SUIT, extInfo: { a: 1 }, jobSource: JobSource.expect }
    )
    const row = await ds.getRepository(MarkAsNotSuitLog).findOneByOrFail({ encryptJobId: 'J1' })
    expect(row.markReason).toBe(MarkAsNotSuitReason.JOB_NOT_SUIT)
    expect(row.extInfo).toBe(JSON.stringify({ a: 1 }))
    expect(row.jobSource).toBe(JobSource.expect)
  })

  it('leaves extInfo undefined when not provided', async () => {
    await saveMarkAsNotSuitRecord(ds, makePayload(), { encryptUserId: 'U9' })
    const row = await ds.getRepository(MarkAsNotSuitLog).findOneByOrFail({ encryptCurrentUserId: 'U9' })
    expect(row.extInfo).toBeNull()
  })
})

describe('saveChatMessageRecord', () => {
  it('bulk-inserts chat message records', async () => {
    const records = [
      {
        encryptFromUserId: 'A',
        encryptToUserId: 'B',
        time: new Date(),
        type: 'text',
        style: 'sent',
        text: 'hi',
      },
      {
        encryptFromUserId: 'B',
        encryptToUserId: 'A',
        time: new Date(),
        type: 'text',
        style: 'received',
        text: 'hello',
      },
    ] as unknown as ChatMessageRecord[]
    await saveChatMessageRecord(ds, records)
    expect(await ds.getRepository(ChatMessageRecord).count()).toBe(2)
  })
})

describe('saveGptCompletionRequestRecord', () => {
  it('copies all keys and inserts usage records', async () => {
    const records = [
      {
        providerCompleteApiUrl: 'https://api.example.com/v1/chat',
        model: 'gpt-x',
        completionTokens: 10,
        promptTokens: 20,
        totalTokens: 30,
        requestStartTime: new Date(),
        hasError: false,
        errorMessage: '',
      },
    ] as unknown as LlmModelUsageRecord[]
    await saveGptCompletionRequestRecord(ds, records)
    const row = await ds.getRepository(LlmModelUsageRecord).findOneByOrFail({ model: 'gpt-x' })
    expect(row.completionTokens).toBe(10)
    expect(row.totalTokens).toBe(30)
    expect(row.hasError).toBe(false)
  })
})

describe('date-window queries', () => {
  it('getNotSuitMarkRecordsInLastSomeDays returns recent records', async () => {
    await saveMarkAsNotSuitRecord(
      ds,
      makePayload(),
      { encryptUserId: 'U1' },
      { markReason: MarkAsNotSuitReason.JOB_NOT_SUIT }
    )
    const recent = await getNotSuitMarkRecordsInLastSomeDays(ds, 7)
    expect(recent.length).toBe(1)
    expect(recent[0].encryptJobId).toBe('J1')
  })

  it('getChatStartupRecordsInLastSomeDays returns recent records', async () => {
    await saveChatStartupRecord(ds, makePayload(), { encryptUserId: 'U1' })
    const recent = await getChatStartupRecordsInLastSomeDays(ds, 30)
    expect(recent.length).toBe(1)
    expect(recent[0].encryptJobId).toBe('J1')
  })
})

describe('getBossIdsByJobIds', () => {
  it('returns matching JobInfo rows for given job ids', async () => {
    await saveJobInfoFromRecommendPage(ds, makePayload())
    await saveJobInfoFromRecommendPage(
      ds,
      makePayload({ jobInfo: { encryptId: 'J2', encryptUserId: 'B2' } })
    )
    const rows = await getBossIdsByJobIds(ds, ['J1', 'J2'])
    expect(rows.map((r) => r.encryptBossId).sort()).toEqual(['B1', 'B2'])
  })

  it('returns empty array for empty id list', async () => {
    expect(await getBossIdsByJobIds(ds, [])).toEqual([])
  })
})

describe('job hire status', () => {
  it('saves and reads a job hire status record', async () => {
    await saveJobHireStatusRecord(ds, {
      encryptJobId: 'J1',
      hireStatus: JobHireStatus.HIRING,
      lastSeenDate: new Date(),
    } as JobHireStatusRecord)
    const row = await getJobHireStatusRecord(ds, 'J1')
    expect(row?.hireStatus).toBe(JobHireStatus.HIRING)
  })

  it('returns null when no record exists', async () => {
    expect(await getJobHireStatusRecord(ds, 'nope')).toBeNull()
  })
})
