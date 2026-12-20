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
 * 字符串/正则模式多维度组合：
 * 城市、经验、薪资类型/范围、公司白名单/黑名单、职位名/类型/描述、活跃度。
 * 数据集中前 8 条各自只违反一个维度，最后一条全部命中；worker 必须只开聊最后一条。
 */
const chromiumPath = resolveTestChromiumPath()
const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'
const TARGET_ID = 'mock-job-combo-target'

test.describe('自动开聊：正则模式多条件组合', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.setTimeout(240_000)

  let mockSite: MockBossSite
  let jobsDir: string
  let runtimeDir: string
  let app: ElectronApplication | undefined
  let page: Page

  test.beforeAll(async () => {
    jobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-combo-jobs-'))
    const bundled = JSON.parse(
      fs.readFileSync(path.resolve('packages/mock-boss-site/data/jobs.json'), 'utf8')
    )
    const template = bundled.jobs[0]

    const makeJob = (id: string, overrides: Record<string, any>) => {
      const job = JSON.parse(JSON.stringify(template))
      const list = {
        ...job.listItem,
        encryptJobId: id,
        encryptBossId: `mock-boss-${id}`,
        encryptBrandId: `mock-brand-${id}`,
        ...overrides
      }
      job.listItem = list
      job.detail.jobInfo = {
        ...job.detail.jobInfo,
        encryptId: id,
        encryptUserId: `mock-boss-${id}`,
        encryptAddressId: `mock-address-${id}`,
        jobName: list.jobName,
        positionName: list.positionName,
        salaryDesc: list.salaryDesc,
        locationName: list.cityName,
        experienceName: list.jobExperience,
        degreeName: list.degreeName,
        postDescription: list.postDescription
      }
      job.detail.bossInfo = {
        ...job.detail.bossInfo,
        activeTimeDesc: overrides.activeTimeDesc,
        brandName: list.brandName
      }
      job.detail.brandComInfo = {
        ...job.detail.brandComInfo,
        encryptBrandId: `mock-brand-${id}`,
        brandName: list.brandName
      }
      return job
    }

    const common = {
      jobName: '前端工程师',
      positionName: '前端开发工程师',
      postDescription: 'Vue3 微服务',
      salaryDesc: '20-35K',
      cityName: '杭州',
      jobExperience: '3-5年',
      degreeName: '本科',
      brandName: '目标科技',
      activeTimeDesc: '今日活跃'
    }
    const jobs = [
      makeJob('mock-job-combo-city', { ...common, cityName: '北京' }),
      makeJob('mock-job-combo-exp', { ...common, jobExperience: '5-10年' }),
      makeJob('mock-job-combo-salary', { ...common, salaryDesc: '10-15K' }),
      makeJob('mock-job-combo-type', { ...common, salaryDesc: '1000-1200元/天' }),
      makeJob('mock-job-combo-blocked', { ...common, brandName: '外包公司' }),
      makeJob('mock-job-combo-name', {
        ...common,
        jobName: 'Java工程师',
        positionName: '后端开发工程师',
        postDescription: 'Spring 微服务'
      }),
      makeJob('mock-job-combo-active', { ...common, activeTimeDesc: '半年前活跃' }),
      makeJob('mock-job-combo-allowlist', { ...common, brandName: '其他公司' }),
      makeJob(TARGET_ID, common)
    ]
    const jobsPath = path.join(jobsDir, 'jobs.json')
    fs.writeFileSync(
      jobsPath,
      JSON.stringify({ seed: 0, counts: { other: jobs.length }, jobs })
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
    expect(state.total).toBe(9)
    await mockSite.reset()
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    app = undefined
    try {
      if (runtimeDir) fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  test('只有全维度命中的职位被开聊', async () => {
    runtimeDir = createIsolatedRuntimeDir()
    seedBossConfig(runtimeDir, {
      jobFilterMatchType: 'regex',
      isSageTimeEnabled: false,
      jobSourceList: [{ type: 'expect', enabled: true }],
      expectJobNameRegExpStr: '前端',
      expectJobTypeRegExpStr: '前端开发',
      expectJobDescRegExpStr: 'Vue',
      jobDetailRegExpMatchLogic: 1,
      expectCityList: ['杭州'],
      expectWorkExpList: ['3-5年'],
      expectCompanies: ['目标'],
      enableCompanyAllowList: true,
      blockCompanyNameRegExpStr: '外包',
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 1,
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      markAsNotActiveSelectedTimeRange: 5,
      jobNotMatchStrategy: 3,
      jobNotActiveStrategy: 3,
      expectCityNotMatchStrategy: 3,
      expectWorkExpNotMatchStrategy: 3,
      expectSalaryNotMatchStrategy: 3,
      blockCompanyNameRegMatchStrategy: 3,
      strategyScopeOptionWhenMarkJobCityNotMatch: 2,
      strategyScopeOptionWhenMarkJobWorkExpNotMatch: 2,
      strategyScopeOptionWhenMarkSalaryNotMatch: 2
    })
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
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })

    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 180_000,
        intervals: [1_000],
        message: '等待 worker 在多条件组合下完成一次开聊'
      })
      .toBeGreaterThan(0)

    expect((await mockSite.state()).lastChatJobId).toBe(TARGET_ID)
    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
  })
})
