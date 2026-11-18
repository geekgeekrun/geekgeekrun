import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord,
  seedBossCookies,
  countProcessesByExe,
  PROVIDED_BOSS_COOKIES
} from './fixtures/browser-runtime'

/**
 * 运行/停止生命周期 E2E（自动开聊 + 已读不回提醒），只验证进程/UI 生命周期，不做 BOSS 站内交互。
 *
 * 覆盖：点击运行后
 *   - 立即点“结束任务”
 *   - 浏览器起来后（运行中）点“结束任务”
 * 断言：程序正确停止（运行浮层关闭 + puppeteer 的 Chromium 进程退出），
 *      且停止后不再自动启动（等待 > 守护重启间隔仍为 0、浮层保持关闭）。
 *
 * 种子：last-used-browser-record 指向真实 Chromium（跳过版本门槛/助手窗口）、
 *      boss-cookies.json 用形状合法的非登录 cookie（过格式门槛）。
 * 前置：pnpm --filter geekgeekrun-ui build:unpack + 桌面 + playwright chromium。
 */

const chromiumPath = resolveTestChromiumPath()

const DEFAULT_BOSS = {
  combineRecommendJobFilterType: 1,
  anyCombineRecommendJobFilter: {
    cityList: [],
    salaryList: [],
    experienceList: [],
    degreeList: [],
    scaleList: [],
    industryList: []
  },
  staticCombineRecommendJobFilterConditions: [],
  isSkipEmptyConditionForCombineRecommendJobFilter: false,
  expectJobRegExpStr: '',
  expectJobNameRegExpStr: '',
  expectJobTypeRegExpStr: '',
  expectJobDescRegExpStr: '',
  jobNotMatchStrategy: 1,
  jobNotActiveStrategy: 1,
  markAsNotActiveSelectedTimeRange: 7,
  expectCityList: [],
  expectCityNotMatchStrategy: 3,
  strategyScopeOptionWhenMarkJobCityNotMatch: 2,
  jobDetailRegExpMatchLogic: 1,
  autoReminder: {
    throttleIntervalMinutes: 10,
    rechatLimitDay: 21,
    geminiApiKey: '',
    rechatContentSource: 1, // 盼回复表情 → 跳过大模型/简历等前置校验，直接启动
    recentMessageQuantityForLlm: 8,
    rechatLlmFallback: 1,
    onlyRemindBossWithExpectJobType: true
  },
  jobSourceList: [{ type: 'expect', enabled: true }],
  isSageTimeEnabled: true,
  sageTimeOpTimes: 100,
  sageTimePauseMinute: 15,
  blockCompanyNameRegExpStr: ''
}

const STOP_BUTTON = '结束任务'
// 守护重启间隔默认 5s，停止后至少等这么久再确认没有自动重启
const NO_RESTART_SETTLE_MS = 8000

interface Flow {
  name: string
  hash: string
  runBtn: string | RegExp
}

const FLOWS: Flow[] = [
  { name: '自动开聊', hash: '#/main-layout/GeekAutoStartChatWithBoss', runBtn: /保存配置，并开始求职/ },
  { name: '已读不回提醒', hash: '#/main-layout/ReadNoReplyReminder', runBtn: '开始提醒' }
]

test.describe('运行/停止生命周期', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let page: Page

  async function launchAtFlow(flow: Flow) {
    runtimeDir = createIsolatedRuntimeDir()
    fs.writeFileSync(path.join(runtimeDir, 'config', 'boss.json'), JSON.stringify(DEFAULT_BOSS))
    seedLastUsedBrowserRecord(runtimeDir, chromiumPath!)
    seedBossCookies(runtimeDir, PROVIDED_BOSS_COOKIES)
    app = await launchApp(runtimeDir, { CHROMIUM_EXECUTABLE_PATH: chromiumPath! })
    page = await app.firstWindow()
    await expect
      .poll(
        async () => {
          await page.evaluate((h) => {
            if (window.location.hash !== h) window.location.hash = h
          }, flow.hash)
          return page.getByRole('button', { name: flow.runBtn }).count()
        },
        { timeout: 30_000, intervals: [400], message: `等待 ${flow.name} 页渲染` }
      )
      .toBeGreaterThan(0)
  }

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  for (const flow of FLOWS) {
    test(`${flow.name}：运行后立即停止 → 正确停止且不自动重启`, async () => {
      await launchAtFlow(flow)
      await page.getByRole('button', { name: flow.runBtn }).click()
      // 运行浮层出现即“立即”停止（浏览器可能尚未起来）
      await expect(page.getByRole('button', { name: STOP_BUTTON })).toBeVisible({
        timeout: 20_000
      })
      await page.getByRole('button', { name: STOP_BUTTON }).click()

      // 浮层关闭
      await expect(page.getByRole('button', { name: STOP_BUTTON })).toBeHidden({
        timeout: 15_000
      })
      // 等待 > 重启间隔：确认已停止且未自动重启（无该 Chromium 进程、浮层仍关闭）
      await page.waitForTimeout(NO_RESTART_SETTLE_MS)
      expect(countProcessesByExe(chromiumPath!)).toBe(0)
      await expect(page.getByRole('button', { name: STOP_BUTTON })).toBeHidden()
    })

    test(`${flow.name}：运行中停止 → 浏览器退出且不自动重启`, async () => {
      await launchAtFlow(flow)
      await page.getByRole('button', { name: flow.runBtn }).click()
      await expect(page.getByRole('button', { name: STOP_BUTTON })).toBeVisible({
        timeout: 20_000
      })
      // 等浏览器起来
      await expect
        .poll(() => countProcessesByExe(chromiumPath!), {
          timeout: 30_000,
          message: '等待 Chromium 进程出现'
        })
        .toBeGreaterThan(0)

      // 运行中点“结束任务”
      await page.getByRole('button', { name: STOP_BUTTON }).click()
      // 浏览器进程退出
      await expect
        .poll(() => countProcessesByExe(chromiumPath!), {
          timeout: 30_000,
          message: '等待 Chromium 进程随停止退出'
        })
        .toBe(0)

      // 等待 > 重启间隔：确认未自动重启
      await page.waitForTimeout(NO_RESTART_SETTLE_MS)
      expect(countProcessesByExe(chromiumPath!)).toBe(0)
      await expect(page.getByRole('button', { name: STOP_BUTTON })).toBeHidden()
    })
  }
})
