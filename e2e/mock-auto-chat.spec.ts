import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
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
 * 自动开聊 × 本地 mock BOSS 站点 E2E。
 *
 * 与 auto-start-chat.spec.ts 的区别：那条只断言浏览器起停，这条真的让 worker
 * 打开 mock 职位页、筛选、点「立即沟通」，并由 mock 站点的 /mock/state 证明确实
 * 收到了 friend/add 请求。测试运行时目录是空的，所以 mock 站点固定使用仓库内置的
 * `data/jobs.json`（当前 62 条，具体数量以文件为准）。
 */
const chromiumPath = resolveTestChromiumPath()
const bundledJobsCount = JSON.parse(
  fs.readFileSync(path.resolve('packages/mock-boss-site/data/jobs.json'), 'utf8')
).jobs.length

const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'

const DEFAULT_CONFIG = {
  jobFilterMatchType: 'regex',
  isSageTimeEnabled: false,
  expectJobNameRegExpStr: '前端',
  expectCityList: [],
  expectWorkExpList: [],
  expectSalaryLow: null,
  expectSalaryHigh: null,
  markAsNotActiveSelectedTimeRange: 0,
  jobNotMatchStrategy: 3,
  jobNotActiveStrategy: 3,
  expectCityNotMatchStrategy: 3,
  blockCompanyNameRegExpStr: '',
  jobSourceList: [{ type: 'expect', enabled: true }]
}

test.describe('自动开聊：mock BOSS 站点投递', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.setTimeout(240_000)

  let mockSite: MockBossSite
  let runtimeDir: string
  let app: ElectronApplication | undefined
  let page: Page

  test.beforeAll(async () => {
    mockSite = await startMockBossSite()
  })

  test.afterAll(async () => {
    await mockSite?.stop()
  })

  test.beforeEach(async () => {
    const state = await mockSite.state()
    expect(state.source).toBe('json')
    expect(state.total).toBe(bundledJobsCount)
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

  test('启动后会向 mock 职位发起一次开聊', async () => {
    await launchForConfig()
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()

    // 遮罩内没有「正在运行中」文案，用运行态的「结束任务」按钮证明遮罩已出现。
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })

    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 120_000,
        intervals: [1_000],
        message: '等待 worker 在 mock 页面上完成一次开聊'
      })
      .toBeGreaterThan(0)

    const state = await mockSite.state()
    expect(state.lastChatJobId).toMatch(/^mock-job-\d{4}$/)

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
  })

  test('按元/天筛选时只向元/天职位开聊', async () => {
    // 不按职位名筛选，只靠计薪方式门槛；前 50 条是月薪 K，日薪职位在数据尾部。
    await launchForConfig({
      expectJobNameRegExpStr: '',
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 100,
      expectSalaryDayYuanHigh: 10000,
      expectSalaryNotMatchStrategy: 3,
      strategyScopeOptionWhenMarkSalaryNotMatch: 2
    })
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })

    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 180_000,
        intervals: [1_000],
        message: '等待 worker 在 mock 页面上开聊元/天职位'
      })
      .toBeGreaterThan(0)

    const state = await mockSite.state()
    expect(state.lastChatJobId).toBeTruthy()
    const detailResponse = await fetch(
      `${mockSite.baseUrl}/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(state.lastChatJobId!)}`
    )
    expect(detailResponse.ok).toBe(true)
    const detail = await detailResponse.json()
    expect(detail.zpData.jobInfo.salaryDesc).toMatch(/元\s*[\/／]\s*天/)

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
  })
})
