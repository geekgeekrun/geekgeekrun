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
import { seedBossConfig } from './fixtures/mock-boss-site'

/**
 * 模拟运行的 AI 验证缓存端到端（add-ai-filter-verification 8.2b）。
 *
 * 覆盖的是缓存真正生效的位置：worker 的列表/详情判定。第一次模拟运行应把
 * 列表与详情结果写进守护进程的 `ai_filter_verification_cache`；第二次模拟
 * 运行对同一职位、同一 Prompt、同一模型必须全部命中缓存，**不再请求模型**。
 *
 * 判定依据取 worker 自己的日志而不是请求计数：
 * `[llm-job-filter] 列表判定完成：缓存命中 N，请求模型 M`。
 * 只要第二次运行出现「缓存命中 > 0、请求模型 0」，就说明缓存生效；
 * 同时断言 LLM stub 的请求数在第二次运行期间没有增长。
 *
 * 用 1 个职位把运行缩短到一轮，避免分页与“哪些职位已缓存”的不确定性。
 */

const chromiumPath = resolveTestChromiumPath()

const SIMULATE_BUTTON = '用当前配置模拟运行'
const STOP_BUTTON = '结束任务'
const START_BUTTON = '保存配置，并开始求职！'

const AI_CONFIG = {
  jobFilterMatchType: 'ai',
  jobFilterLlmPrompt: '只要薪资合适的职位，全部匹配测试职位',
  isSageTimeEnabled: false,
  expectJobNameRegExpStr: '',
  expectCityList: [],
  expectWorkExpList: [],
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

function readLog(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf8')
  } catch {
    return ''
  }
}

function readLogFrom(filePath: string, offset: number): string {
  try {
    const stats = fs.statSync(filePath)
    if (stats.size <= offset) return ''
    const fd = fs.openSync(filePath, 'r')
    const buffer = Buffer.alloc(stats.size - offset)
    fs.readSync(fd, buffer, 0, buffer.length, offset)
    fs.closeSync(fd)
    return buffer.toString('utf8')
  } catch {
    return ''
  }
}

test.describe('模拟运行：AI 验证缓存命中', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.setTimeout(300_000)

  let llmServer: http.Server
  let llmPort = 0
  let listRequests = 0
  let detailRequests = 0
  let jobsDir: string
  let runtimeDir: string
  let app: ElectronApplication | undefined
  let page: Page

  test.beforeAll(async () => {
    jobsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ggr-sim-cache-jobs-'))
    const bundled = JSON.parse(
      fs.readFileSync(
        path.resolve('packages/mock-boss-site/data/jobs.json'),
        'utf8'
      )
    )
    // 只留一条职位：一轮就能把列表 + 详情都判定完
    const job = bundled.jobs[0]
    if (!job) throw new Error('bundled jobs 为空')
    fs.writeFileSync(
      path.join(jobsDir, 'jobs.json'),
      JSON.stringify({ seed: 0, counts: { other: 1 }, jobs: [job] })
    )

    llmServer = http.createServer((req, res) => {
      let body = ''
      req.on('data', (chunk) => {
        body += chunk.toString()
      })
      req.on('end', () => {
        const request = JSON.parse(body || '{}')
        const userContent = String(request.messages?.[1]?.content ?? '')
        let decision: unknown
        try {
          const payload = JSON.parse(userContent)
          if (Array.isArray(payload.职位列表)) {
            listRequests += 1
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
            detailRequests += 1
            decision = {
              match: true,
              score: 90,
              explain: '测试 stub 详情匹配',
              reason: '测试'
            }
          }
        } catch {
          decision = { match: [], mismatch: [], unknown: [] }
        }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify(decision) } }]
          })
        )
      })
    })
    await new Promise<void>((resolve) => llmServer.listen(0, '127.0.0.1', resolve))
    const address = llmServer.address()
    if (!address || typeof address === 'string') throw new Error('LLM stub 端口分配失败')
    llmPort = address.port
  })

  test.afterAll(async () => {
    if (llmServer) await new Promise<void>((resolve) => llmServer.close(() => resolve()))
    if (jobsDir) fs.rmSync(jobsDir, { recursive: true, force: true })
  })

  test.beforeEach(async () => {
    listRequests = 0
    detailRequests = 0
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
      // worker 的 overrideConsole 只在开发态或该变量为 1 时启用；这里读它的日志断言缓存命中
      GEEKGEEKRUN_ENABLE_LOG_TO_FILE: '1',
      // 让应用拉起的 mock 站点只服务这一条职位（两态都从 process.env 继承）
      MOCK_JOBS_SOURCE: 'json',
      MOCK_JOBS_JSON_PATH: path.join(jobsDir, 'jobs.json')
    })
    page = await app.firstWindow()
    await page
      .getByRole('button', { name: START_BUTTON, exact: false })
      .waitFor({ timeout: 30_000 })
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

  test('第一次模拟写入缓存，第二次全部命中且不请求模型', async () => {
    const logPath = path.join(runtimeDir, 'log', 'log.log')

    // ---- 第一次运行：缓存为空，列表 + 详情各请求一次模型 ----
    await page.getByRole('button', { name: SIMULATE_BUTTON }).click()
    // 新增的启动前额度确认：确认后才真正启动 worker
    await page
      .getByRole('button', { name: '我已了解额度会被消耗，请继续运行' })
      .click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 90_000
    })
    // 模拟运行只启动 worker 的浏览器，不应自动打开 Electron 预览窗口
    expect(
      app!.windows().filter((w) => w.url().includes('/web/geek/jobs'))
    ).toHaveLength(0)
    await expect
      .poll(() => listRequests, {
        timeout: 180_000,
        intervals: [500],
        message: '等待第一次模拟运行的列表阶段请求模型'
      })
      .toBeGreaterThan(0)
    await expect
      .poll(() => detailRequests, {
        timeout: 180_000,
        intervals: [500],
        message: '等待第一次模拟运行的详情阶段请求模型'
      })
      .toBeGreaterThan(0)

    // 列表日志出现「缓存命中 0，请求模型 ≥1」= 首轮确实走了模型
    await expect
      .poll(() => /列表判定完成：缓存命中 (\d+)，请求模型 [1-9]\d*/.test(readLog(logPath)), {
        timeout: 180_000,
        intervals: [500],
        message: '等待第一次运行的列表判定日志'
      })
      .toBe(true)

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 30_000
    })
    // 模拟运行结束才提示「模拟运行结束」；真实开聊结束不得提示（见 mock-auto-chat-ai）
    await expect(
      page.locator('.el-message').filter({ hasText: '模拟运行结束' })
    ).toBeVisible({ timeout: 10_000 })
    // 给回写留出落库时间（worker 已停止，不会再有新请求）
    await page.waitForTimeout(1_500)

    const requestsAfterFirstRun = listRequests + detailRequests
    const logOffset = fs.existsSync(logPath) ? fs.statSync(logPath).size : 0

    // ---- 第二次运行：同一职位/Prompt/模型，应全部命中缓存 ----
    await page.getByRole('button', { name: SIMULATE_BUTTON }).click()
    await page
      .getByRole('button', { name: '我已了解额度会被消耗，请继续运行' })
      .click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 90_000
    })

    await expect
      .poll(
        () => {
          const tail = readLogFrom(logPath, logOffset)
          const matches = [...tail.matchAll(/列表判定完成：缓存命中 (\d+)，请求模型 (\d+)/g)]
          return matches.some(
            (match) => Number(match[2]) === 0 && Number(match[1]) > 0
          )
        },
        {
          timeout: 180_000,
          intervals: [500],
          message: '等待第二次模拟运行出现「缓存命中 > 0、请求模型 0」'
        }
      )
      .toBe(true)

    // 模型请求数在第二次运行期间必须保持不变
    expect(listRequests + detailRequests).toBe(requestsAfterFirstRun)

    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 30_000
    })
  })
})
