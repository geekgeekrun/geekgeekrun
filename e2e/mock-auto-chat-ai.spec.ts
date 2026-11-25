import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import http from 'node:http'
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
 * AI 模式主流程：本地 LLM stub 返回全部 match，worker 把五种薪资原文
 * 交给模型后实际开聊。这里不验证模型判断质量，只验证 AI 模式不在本地
 * 按 salaryType 过滤，且列表 Prompt 确实带出全部薪资文案。
 */
const chromiumPath = resolveTestChromiumPath()

const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'

const AI_CONFIG = {
  jobFilterMatchType: 'ai',
  jobFilterLlmPrompt: '按薪资类型判断，全部匹配测试职位',
  isSageTimeEnabled: false,
  expectJobNameRegExpStr: '',
  expectCityList: [],
  expectWorkExpList: [],
  // 故意只勾类型 1：AI 模式不应据此在本地拦掉元/月、元/周、元/天、元/时
  expectSalaryTypeList: [1],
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

test.describe('自动开聊：AI 模式薪资原文与投递', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.setTimeout(240_000)

  let mockSite: MockBossSite
  let llmServer: http.Server
  let llmPort = 0
  let jobsDir: string
  let runtimeDir: string
  let app: ElectronApplication | undefined
  let page: Page
  const listPayloads: any[] = []
  let listMatchMode: 'all' | 'tail-only' = 'all'

  test.beforeAll(async () => {
    jobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-ai-jobs-'))
    const bundled = JSON.parse(
      fs.readFileSync(path.resolve('packages/mock-boss-site/data/jobs.json'), 'utf8')
    )
    const findSalary = (pattern: RegExp) =>
      bundled.jobs.find((job: any) => pattern.test(job.listItem.salaryDesc))
    const picks = [
      findSalary(/\d+(?:\.\d+)?-\d+(?:\.\d+)?K/),
      findSalary(/元\s*[\/／]\s*月/),
      findSalary(/元\s*[\/／]\s*周/),
      findSalary(/元\s*[\/／]\s*天/),
      findSalary(/元\s*[\/／]\s*时/)
    ]
    if (picks.some((job) => !job)) throw new Error('bundled jobs 缺少某种薪资类型')

    const retag = (job: any, index: number) => {
      const clone = JSON.parse(JSON.stringify(job))
      const id = `mock-job-80${String(index).padStart(2, '0')}`
      const bossId = `mock-boss-80${String(index).padStart(2, '0')}`
      const brandId = `mock-brand-80${String(index).padStart(2, '0')}`
      const addressId = `mock-address-80${String(index).padStart(2, '0')}`
      clone.listItem = {
        ...clone.listItem,
        encryptJobId: id,
        encryptBossId: bossId,
        encryptBrandId: brandId
      }
      clone.detail.jobInfo = {
        ...clone.detail.jobInfo,
        encryptId: id,
        encryptUserId: bossId,
        encryptAddressId: addressId
      }
      clone.detail.brandComInfo = { ...clone.detail.brandComInfo, encryptBrandId: brandId }
      return clone
    }
    // 25 条 / mock 站点每页 10 条 = 3 页。前 20 条（8001-8020）在
    // 「tail-only」用例里全部不匹配，目标落在第 3 页，强制走两次翻页。
    const allJobs = [
      ...picks.map((job, index) => retag(job, index + 1)),
      ...Array.from({ length: 20 }, (_, index) => retag(picks[0], index + 6))
    ]
    const jobsPath = path.join(jobsDir, 'jobs.json')
    fs.writeFileSync(
      jobsPath,
      JSON.stringify({
        seed: 0,
        counts: { other: allJobs.length },
        jobs: allJobs
      })
    )
    mockSite = await startMockBossSite({ jobsPath })

    llmServer = http.createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk.toString()
      })
      req.on('end', () => {
        const request = JSON.parse(body || '{}')
        const userContent = String(request.messages?.[1]?.content ?? '')
        const payload = JSON.parse(userContent)
        let decision: unknown
        if (Array.isArray(payload.职位列表)) {
          listPayloads.push(payload)
          if (listMatchMode === 'tail-only') {
            const match: unknown[] = []
            const mismatch: unknown[] = []
            payload.职位列表.forEach((job: any, index: number) => {
              const isTail = Number(String(job.id).slice(-4)) > 8020
              const entry = {
                index,
                score: isTail ? 90 : 10,
                explain: isTail ? '测试 stub 尾部命中' : '测试 stub 前两页不匹配',
                reason: '测试'
              }
              if (isTail) match.push(entry)
              else mismatch.push(entry)
            })
            decision = { match, mismatch, unknown: [] }
          } else {
            decision = {
              match: payload.职位列表.map((_: unknown, index: number) => ({
                index,
                score: 90,
                explain: '测试 stub 全部匹配',
                reason: '测试'
              })),
              mismatch: [],
              unknown: []
            }
          }
        } else {
          decision = { match: true, score: 90, explain: '测试 stub 详情匹配', reason: '测试' }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(decision) } }] }))
      })
    })
    await new Promise<void>((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
    const address = llmServer.address()
    if (!address || typeof address === 'string') throw new Error('LLM stub 端口分配失败')
    llmPort = address.port
  })

  test.afterAll(async () => {
    await mockSite?.stop()
    if (llmServer) await new Promise<void>((resolve) => llmServer.close(() => resolve()))
    if (jobsDir) fs.rmSync(jobsDir, { recursive: true, force: true })
  })

  test.beforeEach(async () => {
    listPayloads.length = 0
    listMatchMode = 'all'
    const state = await mockSite.state()
    expect(state.source).toBe('json')
    expect(state.total).toBe(25)
    expect(state.error).toBeNull()
    await mockSite.reset()
  })

  async function launchForAi() {
    runtimeDir = createIsolatedRuntimeDir()
    seedBossConfig(runtimeDir, AI_CONFIG)
    fs.writeFileSync(
      path.join(runtimeDir, 'config', 'llm.json'),
      JSON.stringify([
        {
          enabled: true,
          providerCompleteApiUrl: `http://127.0.0.1:${llmPort}/v1/chat/completions`,
          providerApiSecret: 'sk-test',
          model: 'test-model'
        }
      ])
    )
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

  test('AI 把五种薪资原文交给模型并实际开聊', async () => {
    await launchForAi()
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })
    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 180_000,
        intervals: [1_000],
        message: '等待 AI 模式在 mock 页面上完成一次开聊'
      })
      .toBeGreaterThan(0)

    expect(listPayloads.length).toBeGreaterThan(0)
    const salaries = new Set(
      listPayloads.flatMap((payload) => payload.职位列表.map((job: any) => job.salary))
    )
    expect([...salaries].join(' | ')).toContain('K')
    expect([...salaries].join(' | ')).toContain('元/月')
    expect([...salaries].join(' | ')).toContain('元/周')
    expect([...salaries].join(' | ')).toContain('元/天')
    expect([...salaries].join(' | ')).toContain('元/时')

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })

    // 真实开聊与模拟运行共用同一个 workerId。真实开聊结束（这里是用户主动结束）
    // 不得弹出「模拟运行结束」的提示——那是模拟运行专属的收尾提示。
    await page.waitForTimeout(1_500)
    await expect(
      page.locator('.el-message').filter({ hasText: '模拟运行结束' })
    ).toHaveCount(0)
  })

  test('列表超过一页时逐页等待，模型单批不超过一页', async () => {
    listMatchMode = 'tail-only'
    await launchForAi()
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 60_000
    })

    // 前两页全部不匹配，worker 必须翻到第 3 页才开聊。
    await expect
      .poll(async () => (await mockSite.state()).chatRequests, {
        timeout: 240_000,
        intervals: [1_000],
        message: '等待 worker 翻到第 3 页并完成一次开聊'
      })
      .toBeGreaterThan(0)

    const state = await mockSite.state()
    expect(Number(String(state.lastChatJobId).slice(-4))).toBeGreaterThan(8020)

    // 25 条 / 每页 10 条 = 3 页。修复前会一路滚到底，模型收到一批 25 条；
    // 修复后每页一次请求，单批不超过页大小。
    expect(listPayloads.length).toBeGreaterThanOrEqual(3)
    for (const payload of listPayloads) {
      expect(payload.职位列表.length).toBeLessThanOrEqual(10)
    }

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
  })
})
