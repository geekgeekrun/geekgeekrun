import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import {
  createIsolatedRuntimeDir,
  launchApp,
  countProcessesByRuntimeDir,
  killProcessesByRuntimeDir
} from './fixtures/electron-app'
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord,
  seedBossCookies,
  countProcessesByExe,
  PROVIDED_BOSS_COOKIES
} from './fixtures/browser-runtime'

/**
 * 守护进程生命周期 E2E。
 *
 * 这一组用例的价值全在**不做兜底清扫**：`closeApp` 与 `globalTeardown` 都会按
 * 运行时目录统扫残留，兜底一开，清理失效也照样绿。因此这里先只关掉应用进程，
 * 然后在**任何清扫之前**数进程——那才是「守护进程真的自己走了」的证据。
 *
 * 用的是生产的宽限期取值（启动 10s + 空闲 30s），所以这几条用例慢，超时也放宽。
 */

/** 启动 10s + 空闲 30s，再留一点余量 */
const IDLE_EXIT_BUDGET_MS = 55_000

async function waitForZeroProcesses(runtimeDir: string, budgetMs: number): Promise<number> {
  const deadline = Date.now() + budgetMs
  let count = countProcessesByRuntimeDir(runtimeDir)
  while (Date.now() < deadline && count > 0) {
    await new Promise((r) => setTimeout(r, 1_000))
    count = countProcessesByRuntimeDir(runtimeDir)
  }
  return count
}

test.describe('守护进程会自己走', () => {
  test('关掉应用后，守护进程在宽限期内自行退出，无需外部清扫', async () => {
    test.setTimeout(120_000)
    const runtimeDir = createIsolatedRuntimeDir()
    try {
      const app = await launchApp(runtimeDir)
      // 应用起来后应当能看到进程挂在这个运行时目录上
      expect(countProcessesByRuntimeDir(runtimeDir)).toBeGreaterThan(0)

      // 只关应用进程，**不**调 closeApp（它会做兜底清扫，那样就什么都没验证）
      await app.close().catch(() => {})

      const remaining = await waitForZeroProcesses(runtimeDir, IDLE_EXIT_BUDGET_MS)
      expect(remaining, '守护进程应当因空转而自行退出').toBe(0)
    } finally {
      killProcessesByRuntimeDir(runtimeDir)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })

  test('首启未同意协议：界面自己退出后，被它拉起的守护进程同样自行退出', async () => {
    test.setTimeout(120_000)
    const runtimeDir = createIsolatedRuntimeDir()
    try {
      // 不写同意标志 → 首启协议窗口会弹出
      const app = await launchApp(runtimeDir)
      expect(countProcessesByRuntimeDir(runtimeDir)).toBeGreaterThan(0)

      // 模拟用户不同意：直接关掉应用（协议未通过时应用本就会 exit(0)）
      await app.close().catch(() => {})

      const remaining = await waitForZeroProcesses(runtimeDir, IDLE_EXIT_BUDGET_MS)
      expect(
        remaining,
        '守护进程已被拉起却永远等不到会话，必须靠空转退出兜住'
      ).toBe(0)
    } finally {
      killProcessesByRuntimeDir(runtimeDir)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })
})

// 「已在运行时再次带参启动 → 第二实例自行退出」这条**没有**放进 E2E。
//
// 手工用打包产物验证过：第二实例确实以 0 退出（同一 --user-data-dir 下拿不到
// Electron 的单例锁）。但同一段逻辑放到 Playwright 的 `_electron.launch` 起的
// 首实例旁边时，第二实例反而拿到了锁、照常跑了下去——差异出在 Playwright 如何
// 拉起 Electron，与本变更改的东西无关。
//
// 与其留一条会误导人的用例，不如如实记下：argv 转发的分发逻辑由
// `features/second-instance.test.ts` 的 8 条单测覆盖；端到端的验证留给 P5——
// 那时 `--mode` 真的会打开一个可断言的窗口，比「进程退没退」结实得多。

const chromiumPath = resolveTestChromiumPath()
const RUN_BUTTON = /保存配置，并开始求职/

test.describe('owner 消失 → 它名下的任务与浏览器一并消失', () => {
  test.skip(!chromiumPath, '需要可用的 Chromium')

  test('任务运行中直接关掉界面，浏览器随之退出', async () => {
    test.setTimeout(120_000)
    const runtimeDir = createIsolatedRuntimeDir()
    try {
      seedLastUsedBrowserRecord(runtimeDir, chromiumPath!)
      seedBossCookies(runtimeDir, PROVIDED_BOSS_COOKIES)
      fs.writeFileSync(
        path.join(runtimeDir, 'config', 'boss.json'),
        JSON.stringify({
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
          expectJobKeywordList: ['前端'],
          greetingMessage: 'hi'
        })
      )

      expect(countProcessesByExe(chromiumPath!)).toBe(0)

      const app = await launchApp(runtimeDir, { CHROMIUM_EXECUTABLE_PATH: chromiumPath! })
      const page = await app.firstWindow()
      await expect
        .poll(
          async () => {
            await page.evaluate(() => {
              const target = '#/main-layout/GeekAutoStartChatWithBoss'
              if (window.location.hash !== target) {
                window.location.hash = target
              }
            })
            return page.getByRole('button', { name: RUN_BUTTON }).count()
          },
          { timeout: 30_000, intervals: [400], message: '等待自动开聊页渲染' }
        )
        .toBeGreaterThan(0)

      await page.getByRole('button', { name: RUN_BUTTON }).click()
      await expect
        .poll(() => countProcessesByExe(chromiumPath!), {
          timeout: 40_000,
          message: '等待 Chromium 起来'
        })
        .toBeGreaterThan(0)

      // 直接关掉界面进程 —— 不点「结束任务」，也不做兜底清扫。
      // 会话没了，它名下的任务就该没，任务的浏览器也该跟着没。
      await app.close().catch(() => {})

      await expect
        .poll(() => countProcessesByExe(chromiumPath!), {
          timeout: 60_000,
          message: '关掉界面后 Chromium 应当随任务一并退出'
        })
        .toBe(0)
    } finally {
      killProcessesByRuntimeDir(runtimeDir)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })
})
