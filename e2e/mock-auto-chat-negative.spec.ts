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
  let kJobId = ''
  let outsideJobId = ''
  let monthJobId = ''
  let inSchoolJobId = ''
  let freshJobId = ''
  let kJobCity = ''

  test.beforeAll(async () => {
    jobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-negative-jobs-'))
    const bundled = JSON.parse(
      fs.readFileSync(path.resolve('packages/mock-boss-site/data/jobs.json'), 'utf8')
    )
    const kJob = bundled.jobs[0]
    const dayJob = bundled.jobs.find((job: any) =>
      /元\s*[\/／]\s*天/.test(job.listItem.salaryDesc)
    )
    const monthJob = bundled.jobs.find((job: any) =>
      /元\s*[\/／]\s*月/.test(job.listItem.salaryDesc)
    )
    if (!dayJob || !monthJob) throw new Error('bundled jobs 缺少元/月或元/天职位')
    kJobId = kJob.listItem.encryptJobId
    kJobCity = kJob.listItem.cityName
    monthJobId = monthJob.listItem.encryptJobId

    const outsideJob = JSON.parse(JSON.stringify(kJob))
    outsideJob.listItem = {
      ...outsideJob.listItem,
      encryptJobId: 'mock-job-9001',
      encryptBossId: 'mock-boss-9001',
      encryptBrandId: 'mock-brand-9001',
      jobName: '后端开发工程师',
      positionName: '后端开发工程师',
      salaryDesc: '10-15K',
      cityName: '上海'
    }
    outsideJob.detail.jobInfo = {
      ...outsideJob.detail.jobInfo,
      encryptId: 'mock-job-9001',
      encryptUserId: 'mock-boss-9001',
      encryptAddressId: 'mock-address-9001',
      jobName: '后端开发工程师',
      positionName: '后端开发工程师',
      salaryDesc: '10-15K',
      locationName: '上海'
    }
    outsideJob.detail.brandComInfo = {
      ...outsideJob.detail.brandComInfo,
      encryptBrandId: 'mock-brand-9001'
    }
    outsideJobId = 'mock-job-9001'

    const inSchoolJob = JSON.parse(JSON.stringify(kJob))
    inSchoolJob.listItem = {
      ...inSchoolJob.listItem,
      encryptJobId: 'mock-job-9002',
      encryptBossId: 'mock-boss-9002',
      encryptBrandId: 'mock-brand-9002',
      jobName: '在校实习岗位',
      jobExperience: '4天/周 3个月'
    }
    inSchoolJob.detail.jobInfo = {
      ...inSchoolJob.detail.jobInfo,
      encryptId: 'mock-job-9002',
      encryptUserId: 'mock-boss-9002',
      encryptAddressId: 'mock-address-9002',
      jobName: '在校实习岗位',
      experienceName: '4天/周 3个月'
    }
    inSchoolJob.detail.brandComInfo = {
      ...inSchoolJob.detail.brandComInfo,
      encryptBrandId: 'mock-brand-9002'
    }
    inSchoolJobId = 'mock-job-9002'

    const freshJob = JSON.parse(JSON.stringify(kJob))
    freshJob.listItem = {
      ...freshJob.listItem,
      encryptJobId: 'mock-job-9003',
      encryptBossId: 'mock-boss-9003',
      encryptBrandId: 'mock-brand-9003',
      jobName: '应届岗位',
      jobExperience: '在校/应届'
    }
    freshJob.detail.jobInfo = {
      ...freshJob.detail.jobInfo,
      encryptId: 'mock-job-9003',
      encryptUserId: 'mock-boss-9003',
      encryptAddressId: 'mock-address-9003',
      jobName: '应届岗位',
      experienceName: '在校/应届'
    }
    freshJob.detail.brandComInfo = {
      ...freshJob.detail.brandComInfo,
      encryptBrandId: 'mock-brand-9003'
    }
    freshJobId = 'mock-job-9003'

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
      JSON.stringify({
        seed: 0,
        counts: { other: 5 },
        jobs: [negotiableJob, outsideJob, kJob, monthJob, dayJob, inSchoolJob, freshJob]
      })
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
    expect(state.total).toBe(7)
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
      GEEKGEEKRUN_MOCK_BOSS_URL: mockSite.baseUrl,
      // 空白名单会弹独立 messageBox；测试里自动选「确定」
      GEEKGEEKRUN_E2E_MESSAGE_BOX_AUTO_SELECT_MS: '1500'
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
    // 上一条用例的 worker 可能还有在途请求，启动前再清一次，避免读到陈旧开聊
    await mockSite.reset()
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

  test('负向区间：低薪职位被跳过，只开聊区间内职位', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35
    })
    expect(state.lastChatJobId).toBe(kJobId)
    expect(salaryDesc).not.toBe('10-15K')
  })

  test('薪资 + 职位名 + 城市同时匹配才开聊', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectJobNameRegExpStr: '前端',
      expectCityList: [kJobCity]
    })
    expect(state.lastChatJobId).toBe(kJobId)
    expect(salaryDesc).not.toBe('10-15K')
  })

  test('同时勾选元/月与元/天时按各自区间开聊', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [2, 4],
      expectSalaryMonthYuanLow: 1,
      expectSalaryMonthYuanHigh: 1000000,
      expectSalaryDayYuanLow: 1,
      expectSalaryDayYuanHigh: 1000000
    })
    expect(salaryDesc).toMatch(/元\s*[\/／]\s*月/)
    expect(state.lastChatJobId).toBe(monthJobId)
  })

  test('未知薪资比较口径不按薪资拦截', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectJobNameRegExpStr: '前端',
      expectSalaryTypeList: [1],
      expectSalaryCalculateWay: 999
    })
    expect(state.lastChatJobId).toBe(kJobId)
    expect(salaryDesc).toMatch(/K/i)
  })

  test('在校生匹配 x天/周 x个月 的职位', async () => {
    const { salaryDesc, state } = await chatOnce({
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectWorkExpList: ['在校生']
    })
    expect(state.lastChatJobId).toBe(inSchoolJobId)
    expect(salaryDesc).toMatch(/K/i)
    const detailResponse = await fetch(
      `${mockSite.baseUrl}/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(inSchoolJobId)}`
    )
    const detail = await detailResponse.json()
    expect(detail.zpData.jobInfo.experienceName).toBe('4天/周 3个月')
  })

  test('应届生匹配在校/应届的职位', async () => {
    const { state } = await chatOnce({
      expectSalaryTypeList: [1],
      expectSalaryLow: 20,
      expectSalaryHigh: 35,
      expectWorkExpList: ['应届生']
    })
    expect(state.lastChatJobId).toBe(freshJobId)
    const detailResponse = await fetch(
      `${mockSite.baseUrl}/wapi/zpgeek/job/detail.json?jobId=${encodeURIComponent(freshJobId)}`
    )
    const detail = await detailResponse.json()
    expect(detail.zpData.jobInfo.experienceName).toBe('在校/应届')
  })

  test('空白名单：worker 弹出提示并终止，不投递任何职位', async () => {
    // UI 表单会拦住空白名单，这里直接调启动 IPC，验证 worker 自身的保护
    await launchForConfig({ expectSalaryTypeList: [] })
    await page.evaluate(() =>
      (window as any).electron.ipcRenderer.invoke('run-geek-auto-start-chat-with-boss')
    )

    // 提示框在独立 messageBox 进程里，测试通过自动选择环境变量关闭；
    // 这里只等 worker 终止后的结果：没有任何开聊或标记。
    await page.waitForTimeout(5_000)
    const state = await mockSite.state()
    expect(state.chatRequests).toBe(0)
    expect(state.notSuitRequests).toBe(0)
  })

  test('本地标记策略：薪资不匹配只写本地记录，不在 mock BOSS 标记', async () => {
    const { salaryDesc } = await chatOnce({
      expectSalaryTypeList: [4],
      expectSalaryDayYuanLow: 1,
      expectSalaryDayYuanHigh: 10000,
      expectSalaryNotMatchStrategy: 2,
      strategyScopeOptionWhenMarkSalaryNotMatch: 1
    })
    expect(salaryDesc).toMatch(/元\s*[\/／]\s*天/)
    expect((await mockSite.state()).notSuitRequests).toBe(0)

    const lock = JSON.parse(
      fs.readFileSync(path.join(runtimeDir, 'run', 'daemon.lock'), 'utf8')
    ) as { port: number; token: string }
    await expect
      .poll(
        async () => {
          const response = await fetch(
            `http://127.0.0.1:${lock.port}/api/records/markAsNotSuitRecord?pageNo=1&pageSize=100`,
            { headers: { authorization: `Bearer ${lock.token}` } }
          )
          const body = await response.json()
          return (body.data as any[]).map((row) => row.encryptJobId)
        },
        { timeout: 20_000, intervals: [500], message: '等待本地标记记录写入' }
      )
      .toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`${outsideJobId}|${kJobId}`))]))
  })
})
