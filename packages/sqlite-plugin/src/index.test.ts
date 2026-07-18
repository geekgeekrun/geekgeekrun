import 'reflect-metadata'
import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { DataSource } from 'typeorm'
import { patchColumnMetadataForEsbuild } from '../test/test-helpers'
import SqlitePlugin, { initDb } from './index'
import { UserInfo } from './entity/UserInfo'
import { ChatStartupLog } from './entity/ChatStartupLog'
import { MarkAsNotSuitLog } from './entity/MarkAsNotSuitLog'
import { JobInfo } from './entity/JobInfo'
import { JobHireStatusRecord } from './entity/JobHireStatusRecord'
import {
  saveJobInfoFromRecommendPage,
  saveChatStartupRecord,
  saveMarkAsNotSuitRecord,
} from './handlers'
import { MarkAsNotSuitOp, MarkAsNotSuitReason, JobSource } from './enums'

// esbuild metadata compensation must run before any DataSource is initialized,
// including the one SqlitePlugin builds in its constructor.
beforeAll(() => {
  patchColumnMetadataForEsbuild()
})

const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o))
function makePayload(overrides: Record<string, any> = {}) {
  const base = {
    bossInfo: { name: 'Alice', title: 'HR', brandName: 'BrandX', activeTimeDesc: '刚刚活跃' },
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
      introduce: 'x',
      labels: [],
    },
    jobInfo: {
      encryptId: 'J1',
      encryptUserId: 'B1',
      jobName: 'Backend',
      positionName: 'Backend',
      locationName: '上海',
      experienceName: '3-5年',
      degreeName: '本科',
      salaryDesc: '20-40K',
      payTypeDesc: '月薪',
      address: 'addr',
      jobStatusDesc: '招聘中',
      postDescription: 'desc',
      showSkills: [],
      invalidStatus: false,
    },
  }
  return clone({
    ...base,
    bossInfo: { ...base.bossInfo, ...(overrides.bossInfo ?? {}) },
    brandComInfo: { ...base.brandComInfo, ...(overrides.brandComInfo ?? {}) },
    jobInfo: { ...base.jobInfo, ...(overrides.jobInfo ?? {}) },
  })
}

// Fake tapable-like hook registry that just records tapped callbacks.
function createFakeHooks() {
  const mk = () => {
    const _handlers: Function[] = []
    return {
      tap: (_n: string, fn: Function) => _handlers.push(fn),
      tapPromise: (_n: string, fn: Function) => _handlers.push(fn),
      _handlers,
    }
  }
  return {
    pageGotten: mk(),
    userInfoResponse: mk(),
    mainFlowWillLaunch: mk(),
    jobDetailIsGetFromRecommendList: mk(),
    newChatStartup: mk(),
    jobMarkedAsNotSuit: mk(),
  }
}

describe('initDb', () => {
  it('initializes a temp-file DB, runs all migrations, has synchronize off', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sqlite-'))
    const dbFile = path.join(dir, 'test.sqlite')
    const ds = await initDb(dbFile)
    try {
      expect(ds.isInitialized).toBe(true)
      expect(ds.options.synchronize).toBe(false)
      expect(fs.existsSync(dbFile)).toBe(true)

      const migrations: Array<{ name: string }> = await ds.query('SELECT name FROM migrations')
      expect(migrations.length).toBe(6)

      const views: Array<{ name: string }> = await ds.query(
        "SELECT name FROM sqlite_master WHERE type='view'"
      )
      // migrations create the 5 library views
      expect(views.length).toBe(5)
    } finally {
      await ds.destroy()
      for (const suffix of ['', '-wal', '-shm']) {
        try {
          fs.rmSync(dbFile + suffix)
        } catch {
          /* ignore */
        }
      }
      try {
        fs.rmdirSync(dir)
      } catch {
        /* ignore */
      }
    }
  })
})

describe('SqlitePlugin', () => {
  let plugin: SqlitePlugin
  let ds: DataSource
  let hooks: ReturnType<typeof createFakeHooks>

  beforeEach(async () => {
    plugin = new SqlitePlugin(':memory:')
    ds = await plugin.initPromise
    hooks = createFakeHooks()
    plugin.apply(hooks)
  })
  afterEach(async () => {
    if (ds?.isInitialized) await ds.destroy()
  })

  it('defaults runRecordId to 0 when not passed via argv', () => {
    expect(plugin.runRecordId).toBe(0)
  })

  it('registers all documented hooks', () => {
    expect(hooks.pageGotten._handlers).toHaveLength(1)
    expect(hooks.userInfoResponse._handlers).toHaveLength(1)
    expect(hooks.mainFlowWillLaunch._handlers).toHaveLength(1)
    expect(hooks.jobDetailIsGetFromRecommendList._handlers).toHaveLength(2)
    expect(hooks.newChatStartup._handlers).toHaveLength(1)
    expect(hooks.jobMarkedAsNotSuit._handlers).toHaveLength(1)
  })

  describe('userInfoResponse hook', () => {
    it('saves user and stores userInfo when code === 0', async () => {
      await hooks.userInfoResponse._handlers[0]({
        userInfoResponse: { code: 0, zpData: { encryptUserId: 'U1', name: 'Neo' } },
      })
      expect(plugin.userInfo).toMatchObject({ encryptUserId: 'U1', name: 'Neo' })
      const saved = await ds.getRepository(UserInfo).findOneByOrFail({ encryptUserId: 'U1' })
      expect(saved.name).toBe('Neo')
    })

    it('does nothing on non-zero code', async () => {
      await hooks.userInfoResponse._handlers[0]({ userInfoResponse: { code: 1 } })
      expect(await ds.getRepository(UserInfo).count()).toBe(0)
    })

    it('does nothing when called with no argument', async () => {
      await hooks.userInfoResponse._handlers[0]()
      expect(await ds.getRepository(UserInfo).count()).toBe(0)
    })
  })

  describe('jobDetailIsGetFromRecommendList hook', () => {
    it('saves job info and a HIRING hire-status record', async () => {
      const payload = makePayload()
      await hooks.jobDetailIsGetFromRecommendList._handlers[0](payload)
      await hooks.jobDetailIsGetFromRecommendList._handlers[1](payload)
      expect(await ds.getRepository(JobInfo).findOneByOrFail({ encryptJobId: 'J1' })).toBeTruthy()
      const hire = await ds.getRepository(JobHireStatusRecord).findOneByOrFail({ encryptJobId: 'J1' })
      expect(hire.hireStatus).toBe(1)
    })
  })

  describe('newChatStartup / jobMarkedAsNotSuit hooks', () => {
    beforeEach(async () => {
      // set userInfo (used as encryptCurrentUserId)
      await hooks.userInfoResponse._handlers[0]({
        userInfoResponse: { code: 0, zpData: { encryptUserId: 'U1', name: 'Neo' } },
      })
    })

    it('newChatStartup persists a chat startup log using runRecordId', async () => {
      await hooks.newChatStartup._handlers[0](makePayload(), { jobSource: JobSource.recommend })
      const row = await ds.getRepository(ChatStartupLog).findOneByOrFail({ encryptJobId: 'J1' })
      expect(row.encryptCurrentUserId).toBe('U1')
      expect(row.autoStartupChatRecordId).toBe(0)
      expect(row.jobSource).toBe(JobSource.recommend)
    })

    it('jobMarkedAsNotSuit persists a mark log', async () => {
      await hooks.jobMarkedAsNotSuit._handlers[0](makePayload(), {
        markReason: MarkAsNotSuitReason.JOB_NOT_SUIT,
      })
      const row = await ds.getRepository(MarkAsNotSuitLog).findOneByOrFail({ encryptJobId: 'J1' })
      expect(row.markReason).toBe(MarkAsNotSuitReason.JOB_NOT_SUIT)
      expect(row.encryptCurrentUserId).toBe('U1')
    })
  })

  describe('pageGotten hook', () => {
    it('saves job info when a matching job-detail response arrives', async () => {
      let responseCb: Function | undefined
      const page = {
        on: (evt: string, cb: Function) => {
          if (evt === 'response') responseCb = cb
        },
      }
      hooks.pageGotten._handlers[0](page)
      expect(responseCb).toBeTypeOf('function')

      await responseCb!({
        url: () => 'https://www.zhipin.com/wapi/zpgeek/job/detail.json?x=1',
        json: async () => ({ code: 0, zpData: makePayload() }),
      })
      expect(await ds.getRepository(JobInfo).findOneByOrFail({ encryptJobId: 'J1' })).toBeTruthy()
      expect(
        await ds.getRepository(JobHireStatusRecord).findOneByOrFail({ encryptJobId: 'J1' })
      ).toBeTruthy()
    })

    it('ignores unrelated response urls', async () => {
      let responseCb: Function | undefined
      hooks.pageGotten._handlers[0]({
        on: (evt: string, cb: Function) => {
          if (evt === 'response') responseCb = cb
        },
      })
      await responseCb!({
        url: () => 'https://www.zhipin.com/other.json',
        json: async () => ({ code: 0, zpData: makePayload() }),
      })
      expect(await ds.getRepository(JobInfo).count()).toBe(0)
    })
  })

  describe('mainFlowWillLaunch hook (backfill)', () => {
    const strategyArgs = (over: Record<string, any> = {}) => ({
      jobNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
      jobNotActiveStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
      expectCityNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
      blockJobNotSuit: new Set<string>(),
      blockBossNotActive: new Set<string>(),
      blockBossNotNewChat: new Set<string>(),
      ...over,
    })

    async function seed() {
      // job J1 -> boss B1 (so chatted-job -> boss backfill works)
      await saveJobInfoFromRecommendPage(ds, makePayload())
      // mark logs of three reasons
      await saveMarkAsNotSuitRecord(ds, makePayload({ jobInfo: { encryptId: 'J1' } }), { encryptUserId: 'U1' }, { markReason: MarkAsNotSuitReason.JOB_NOT_SUIT })
      await saveMarkAsNotSuitRecord(ds, makePayload({ jobInfo: { encryptId: 'J2' } }), { encryptUserId: 'U1' }, { markReason: MarkAsNotSuitReason.BOSS_INACTIVE })
      await saveMarkAsNotSuitRecord(ds, makePayload({ jobInfo: { encryptId: 'J3' } }), { encryptUserId: 'U1' }, { markReason: MarkAsNotSuitReason.JOB_CITY_NOT_SUIT })
      // chatted J1 in last 30 days
      await saveChatStartupRecord(ds, makePayload({ jobInfo: { encryptId: 'J1' } }), { encryptUserId: 'U1' })
    }

    it('backfills block sets from local mark records and chatted bosses', async () => {
      await seed()
      const args = strategyArgs()
      await hooks.mainFlowWillLaunch._handlers[0](args)

      expect([...args.blockJobNotSuit].sort()).toEqual(['J1', 'J2', 'J3'])
      // chatted job J1 -> boss B1
      expect([...args.blockBossNotNewChat]).toEqual(['B1'])
    })

    it('does nothing when no strategy is set to MARK_ON_LOCAL', async () => {
      await seed()
      const args = strategyArgs({
        jobNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
        jobNotActiveStrategy: MarkAsNotSuitOp.NO_OP,
        expectCityNotMatchStrategy: MarkAsNotSuitOp.NO_OP,
      })
      await hooks.mainFlowWillLaunch._handlers[0](args)
      expect(args.blockJobNotSuit.size).toBe(0)
      expect(args.blockBossNotNewChat.size).toBe(0)
    })

    it('returns early (no boss backfill) when there are no chatted jobs', async () => {
      // only a mark record, no chat startup records
      await saveMarkAsNotSuitRecord(ds, makePayload({ jobInfo: { encryptId: 'J1' } }), { encryptUserId: 'U1' }, { markReason: MarkAsNotSuitReason.JOB_NOT_SUIT })
      const args = strategyArgs()
      await hooks.mainFlowWillLaunch._handlers[0](args)
      expect([...args.blockJobNotSuit]).toEqual(['J1'])
      expect(args.blockBossNotNewChat.size).toBe(0)
    })

    it('honors MARK_ON_BOSS branch when another strategy triggers entry', async () => {
      await seed()
      const args = strategyArgs({
        jobNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_BOSS,
        jobNotActiveStrategy: MarkAsNotSuitOp.NO_OP,
        expectCityNotMatchStrategy: MarkAsNotSuitOp.MARK_AS_NOT_SUIT_ON_LOCAL,
      })
      await hooks.mainFlowWillLaunch._handlers[0](args)
      // jobNotMatch (ON_BOSS) -> J1 ; expectCity (ON_LOCAL) -> J3
      expect([...args.blockJobNotSuit].sort()).toEqual(['J1', 'J3'])
    })
  })
})
