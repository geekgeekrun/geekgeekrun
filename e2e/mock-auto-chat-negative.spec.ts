import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord,
  seedBossCookies,
  PROVIDED_BOSS_COOKIES
} from './fixtures/browser-runtime'
import { startMockBossSite, seedBossConfig, type MockBossSite } from './fixtures/mock-boss-site'

/**
 * 主动开聊主流程的负向/策略场景：
 * - 面议（无法解析薪资）：无范围时放行开聊；有范围时跳过且不标记。
 * - 已知类型不在白名单且策略为 BOSS 标记：真实标记 mock 职位，再开聊匹配职位。
 */
const chromiumPath = resolveTestChromiumPath()

const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'
const NEGOTIABLE_JOB_ID = 'mock-job-9000'

const DEFAULT_CONFIG = {
  jobFilterMatchType: 'regex',
  isSageTimeEnabled: false,
  expectJobNameRegExpStr: '',
  expectCityList: [],
  expectWorkExpList: [],
  expectSalaryLow: null,
  expectSalaryHigh: null,
  markAsNotActiveSelectedTimeRange: 0,
  jobNotMatchStrategy: 3,
  jobNotActiveStrategy: 3,
  expectCityNotMatchStrategy: 3,
  expectSalaryNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkSalaryNotMatch: 2,
  blockCompanyNameRegExpStr: '',
  jobSourceList: [{ type: 'expect', enabled: true }]
}

test.describe('自动开聊：负向与薪资标记策略', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.setTimeout(240_000)

  let mockSite: MockBossSite
  let jobsDir: string
  let runtimeDir: string
  let app: ElectronApplication | undefined
  let page: Page

  test.beforeAll(async () => {
    jobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-negative-jobs-'))
    const bundled = JSON.parse(
      fs.readFileSync(path.resolve('packages/mock-boss-site/data/jobs.json'), 'utf8')
    )
    const kJob = bundled.jobs[0]
    const dayJob = bundled.jobs.find((job: any) =>
      /元\s*[\/／]\s*天/.test(job.listItem.salaryDesc)
    )
    if (!dayJob) throw new Error('bundled jobs 缺少元/天职位')

    const negotiableJob = JSON.parse(JSON.stringify(kJob))
    negotiableJob.listItem = {
      ...negotiableJob.listItem,
      encryptJobId: NEGOTIABLE_JOB_ID,
      encryptBossId: 'mock-boss-9000',
      encryptBrandId: 'mock-brand-9000',
      jobName: '薪资面议测试职位',
      positionName: '测试职位',
      salaryDesc: '面议'
    }
    negotiableJob.detail.jobInfo = {
      ...negotiableJob.detail.jobInfo,
      encryptId: NEGOTIABLE_JOB_ID,
      encryptUserId: 'mock-boss-9000',
      encryptAddressId: 'mock-address-9000',
      jobName: '薪资面议测试职位',
      positionName: '测试职位',
      salaryDesc: '面议'
    }
    negotiableJob.detail.brandComInfo = {
      ...negotiableJob.detail.brandComInfo,
      encryptBrandId: 'mock-brand-9000'
    }

    const jobsPath = path.join(jobsDir, 'jobs.json')
    fs.writeFileSync(
      jobsPath,
      JSON.stringify({ seed: 0, counts: { other: 3 }, jobs: [negotiableJob, kJob, dayJob] })
    )
    mockSite = await startMockBossSite({ jobsPath })
  })

  test.afterAll(async () => {
    await mockSite?.stop()
    if (jobsDir) fs.rmSync(jobsDir, { recursive: true, force: true })
  })

  test.beforeEach(async () => {
    const state = await mockSite.state()
    expect(state.source).toBe('json')
    expect(state.total).toBe(3)
    expect(state.error).toBeNull()
    await mockSite.reset()
  })

  async function launchForConfig(overrides: Record<string, unknown> = {}) {
    runtimeDir = createIsolatedRuntimeDir()
    seedBossConfig(runtimeDir, { ...DEFAULT_CONFIG, ...overrides })
    seedLastUsedBrowserRecord(runtimeDir, chromiumPath!)
    seedBossCookies(runtimeDir, PROVIDED_BOSS_COOKIES)
    app = await launchApp(runtimeDir, {
      CHROMIUM_EXECUTABLE_PATH: chromiumPath!,
      GEEKGEEKRUN_MOCK_BOSS_URL: mockSite.baseUrl
    })
    page = await app.firstWindow()
    await page
      .getByRole('button', { name: START_BUTTON, exact: false })
      .waitFor({ timeout: 30_000 })
  }

  test.afterEach(async () => {
    if (app) await closeApp(app)
    app = undefined
    try {
      if (runtimeDir) fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  async function chatOnce(overrides: Record<string, unknown> = {}): Promise<{
    salaryDesc: string
    state: Awaited<ReturnType<MockBossSite['state']>>
  }> {
    await launchForConfig(overrides)
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })
    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 180_000,
        intervals: [1_000],
        message: '等待 worker 在 mock 页面上完成一次开聊'
      })
      .toBeGreaterThan(0)

    const state = await mockSite.state()
    expect(state.lastChatJobId).toBeTruthy()
    const detailResponse = await fetch(
      `${mockSite.baseUrl}/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(state.lastChatJobId!)}`
    )
    expect(detailResponse.ok).toBe(true)
    const detail = await detailResponse.json()
    const salaryDesc = detail.zpData.jobInfo.salaryDesc as string
    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
    return { salaryDesc, state }
  }

  test('面议职位：没有填写薪资范围时放行开聊', async () => {
    const { salaryDesc, state } = await chatOnce()
    expect(salaryDesc).toBe('面议')
    expect(state.lastChatJobId).toBe(NEGOTIABLE_JOB_ID)
    expect((await mockSite.state()).notSuitRequests).toBe(0)
  })

  test('面议职位：填写了薪资范围时跳过且不在 BOSS 标记', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35
    })
    expect(salaryDesc).not.toBe('面议')
    expect(state.lastChatJobId).not.toBe(NEGOTIABLE_JOB_ID)
    // 面议职位被跳过，K 职位命中；不能对任何职位发起 BOSS 标记
    expect((await mockSite.state()).notSuitRequests).toBe(0)
  })

  test('已知类型不在白名单且策略为 BOSS 标记：标记后继续开聊匹配职位', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 1,
      expectSalaryDayYuanHigh: 10000,
      expectSalaryNotMatchStrategy: 1,
      strategyScopeOptionWhenMarkSalaryNotMatch: 1
    })
    expect(salaryDesc).toMatch(/元\s*[\/／]\s*天/)
    expect((await mockSite.state()).notSuitRequests).toBeGreaterThan(0)
    expect(state.lastChatJobId).not.toBe(NEGOTIABLE_JOB_ID)
  })
})
