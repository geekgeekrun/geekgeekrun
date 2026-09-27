import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { saveChatStartupRecord, saveMarkAsNotSuitRecord } from './persistence-write.service.js'
import { ChatStartupLog } from '../entities/ChatStartupLog.js'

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
