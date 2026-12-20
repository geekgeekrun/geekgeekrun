import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import { waitForGtagEvent } from './fixtures/analytics-events'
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

  /** 启动、等到第一次开聊、回查该职位薪资文案，然后停止。 */
  async function chatOnce(overrides: Record<string, unknown> = {}): Promise<string> {
    await launchForConfig(overrides)
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()

    // 遮罩内没有「正在运行中」文案，用运行态的「结束任务」按钮证明遮罩已出现。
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
    expect(state.lastChatJobId).toMatch(/^mock-job-\d{4}$/)
    const detailResponse = await fetch(
      `${mockSite.baseUrl}/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(state.lastChatJobId!)}`
    )
    expect(detailResponse.ok).toBe(true)
    const detail = await detailResponse.json()
    const salaryDesc = detail.zpData.jobInfo.salaryDesc as string

    await waitForGtagEvent(runtimeDir, 'run_started', (e) => e.params.worker_mode === 'geekAutoStartWithBossMain')
    await waitForGtagEvent(runtimeDir, 'new_chat_startup', (e) => e.params.recruitPlatform === 'boss', { timeout: 20_000 })
    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
    await waitForGtagEvent(runtimeDir, 'run_ended', (e) => e.params.worker_mode === 'geekAutoStartWithBossMain', { timeout: 20_000 })
    return salaryDesc
  }

  test('默认配置向月薪 K 职位发起开聊', async () => {
    const salaryDesc = await chatOnce()
    expect(salaryDesc).toMatch(/K/i)
  })

  test('按总包筛选时使用年包换算并开聊对应职位', async () => {
    // 30-50K·19薪 = 57-95 万/年，只有按年包换算才会与 60-95 万相交；
    // 若误把 60-95 当月薪 K 比较，这条职位会被跳过。
    const salaryDesc = await chatOnce({
      expectJobNameRegExpStr: '',
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 2,
      expectSalaryLow: 60,
      expectSalaryHigh: 95,
      expectSalaryNotMatchStrategy: 3,
      strategyScopeOptionWhenMarkSalaryNotMatch: 2
    })
    expect(salaryDesc).toBe('30-50K·19薪')
  })

  const SALARY_UNIT_CASES = [
    {
      type: 2,
      label: '元/月',
      lowKey: 'expectSalaryMonthYuanLow',
      highKey: 'expectSalaryMonthYuanHigh',
      pattern: /元\s*[\/／]\s*月/
    },
    {
      type: 3,
      label: '元/周',
      lowKey: 'expectSalaryWeekYuanLow',
      highKey: 'expectSalaryWeekYuanHigh',
      pattern: /元\s*[\/／]\s*周/
    },
    {
      type: 4,
      label: '元/天',
      lowKey: 'expectSalaryDayYuanLow',
      highKey: 'expectSalaryDayYuanHigh',
      pattern: /元\s*[\/／]\s*天/
    },
    {
      type: 5,
      label: '元/时',
      lowKey: 'expectSalaryHourYuanLow',
      highKey: 'expectSalaryHourYuanHigh',
      pattern: /元\s*[\/／]\s*时/
    }
  ]

  for (const { type, label, lowKey, highKey, pattern } of SALARY_UNIT_CASES) {
    test(`按${label}筛选时只向${label}职位开聊`, async () => {
      const salaryDesc = await chatOnce({
        // 不按职位名筛选，只靠计薪方式门槛。
        expectJobNameRegExpStr: '',
        expectSalaryTypeList: [type],
        [lowKey]: 1,
        [highKey]: 100000,
        expectSalaryNotMatchStrategy: 3,
        strategyScopeOptionWhenMarkSalaryNotMatch: 2
      })
      expect(salaryDesc).toMatch(pattern)
    })
  }
})
