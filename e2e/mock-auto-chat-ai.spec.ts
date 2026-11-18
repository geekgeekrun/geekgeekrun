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
    const negotiable = JSON.parse(JSON.stringify(picks[0]))
    negotiable.listItem.salaryDesc = '面议'
    negotiable.detail.jobInfo.salaryDesc = '面议'
    picks.push(negotiable)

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
    const jobsPath = path.join(jobsDir, 'jobs.json')
    fs.writeFileSync(
      jobsPath,
      JSON.stringify({
        seed: 0,
        counts: { other: picks.length },
        jobs: picks.map((job, index) => retag(job, index + 1))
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
    const state = await mockSite.state()
    expect(state.source).toBe('json')
    expect(state.total).toBe(6)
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
    expect([...salaries].join(' | ')).toContain('面议')

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 20_000
    })
  })
})
