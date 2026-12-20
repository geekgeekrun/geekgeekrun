import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { initDb } from './init-db.js'
import { saveChatStartupRecord, saveUserInfo } from './persistence-write.service.js'
import { queryRecords } from './queries.js'

/**
 * user_info 必须真的被写入。
 *
 * 迁到 daemon 端点时，`userInfoResponse` hook 里的
 * `userInfoRepository.save({ encryptUserId, name })` 被删成了一句注释
 * 「暂未通过 daemon 端点暴露——这里只存到内存」。这个缺失不会立刻报错，
 * 它的后果藏在视图里：`VChatStartupLog` / `VMarkAsNotSuitLog` 都
 * `LEFT JOIN user_info` 取 `user_info.name as userName`，不写入 ⇒ userName 恒为 NULL。
 *
 * 所以这里断言的不是「saveUserInfo 没报错」，而是**视图里真的读得到 userName**——
 * 那才是这段代码存在的理由。
 */

let dataSource: DataSource
let dbDir: string

beforeAll(async () => {
  dbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-userinfo-'))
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

describe('saveUserInfo', () => {
  it('写入后，开聊记录视图能 JOIN 出 userName', async () => {
    await saveUserInfo({ encryptUserId: 'user-A', name: '张三' }, dataSource)
    await saveChatStartupRecord(
      { jobInfo: { encryptId: 'job-A' } },
      { encryptUserId: 'user-A' },
      {},
      dataSource
    )

    // 视图 SELECT 的是 `job_info.*`，本用例没造 job_info 行，所以 encryptJobId 会是
    // NULL——不能用它来筛。这里本就只有一条开聊记录，直接取。
    const page = await queryRecords(dataSource, 'autoStartChatRecord', {})
    expect(page.data, '应当能查到刚写入的开聊记录').toHaveLength(1)
    expect(
      page.data[0].userName,
      'user_info 未写入时这里会是 null——正是迁移中丢掉的那一步'
    ).toBe('张三')
  })

  it('同一账号重复写入是幂等的（主键 upsert，不产生重复行）', async () => {
    await saveUserInfo({ encryptUserId: 'user-B', name: '李四' }, dataSource)
    await saveUserInfo({ encryptUserId: 'user-B', name: '李四改名' }, dataSource)

    const rows = await dataSource
      .getRepository('UserInfo')
      .find({ where: { encryptUserId: 'user-B' } })
    expect(rows).toHaveLength(1)
    expect((rows[0] as { name: string }).name).toBe('李四改名')
  })

  it('缺 encryptUserId 时安静跳过，不抛错', async () => {
    await expect(saveUserInfo({ name: '没有 id' }, dataSource)).resolves.toBeUndefined()
  })
})
