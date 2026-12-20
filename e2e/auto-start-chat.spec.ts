import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import {
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord,
  seedBossCookies,
  countProcessesByExe,
  PROVIDED_BOSS_COOKIES
} from './fixtures/browser-runtime'

/**
 * 自动开聊「开聊 / 停止」生命周期 E2E（稳健范围）。
 *
 * 只断言生命周期与 UI 反馈，不依赖真实 BOSS 登录：
 *  - 开聊：点击“保存配置，并开始求职！”→ 运行浮层出现“结束任务”按钮 + puppeteer
 *    启动的 Chromium 进程出现。
 *  - 停止：点击“结束任务”→ 该 Chromium 进程退出 + 浮层关闭。
 *
 * 种子：last-used-browser-record 指向真实 Chromium（跳过版本门槛与助手窗口）、
 *      boss-cookies.json 用形状合法的非登录 cookie（过 cookie 格式门槛）。
 *
 * 前置：pnpm --filter geekgeekrun-ui build:unpack + 桌面 + playwright chromium +
 *      正确的 better-sqlite3。根 postinstall 以 build-from-source 产出 N-API 通用二进制
 *      （同时兼容 Node 与 Electron）；否则点击开聊时主进程 DB 调用
 *      saveAndGetCurrentRunRecord 会因 NODE_MODULE_VERSION 不匹配抛错、start-worker 不触发、
 *      浏览器不启动（此前 overlay 停在“启动子进程”正是此因，曾被误判为 worker 阻塞）。
 */
const chromiumPath = resolveTestChromiumPath()

const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'

test.describe('自动开聊：开聊/停止生命周期', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')
  // 串行：两条用例都要拉起打包应用 + Chromium，避免并发抢资源
  test.describe.configure({ mode: 'serial' })

  let runtimeDir: string
  let app: ElectronApplication
  let page: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    seedLastUsedBrowserRecord(runtimeDir, chromiumPath!)
    seedBossCookies(runtimeDir, PROVIDED_BOSS_COOKIES)
    app = await launchApp(runtimeDir, { CHROMIUM_EXECUTABLE_PATH: chromiumPath! })
    page = await app.firstWindow()
    // 首启 splash → pre-enter-setting-ui（浏览器已就绪）→ router.replace('/main-layout')
    // → 重定向到 /main-layout/GeekAutoStartChatWithBoss（含“保存配置，并开始求职！”）
    await page
      .getByRole('button', { name: START_BUTTON, exact: false })
      .waitFor({ timeout: 30_000 })
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // 后台进程可能短暂占用
    }
  })

  test('点击开聊后浏览器进程启动且界面显示运行中', async () => {
    expect(countProcessesByExe(chromiumPath!)).toBe(0) // 基线：无该 Chromium 进程
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()

    // UI 反馈：运行浮层出现运行态的「结束任务」按钮
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 20_000
    })

    // 浏览器进程起来（Chrome 会派生多个进程，>0 即证明已启动）
    await expect
      .poll(() => countProcessesByExe(chromiumPath!), {
        timeout: 30_000,
        message: '等待 puppeteer 启动的 Chromium 进程出现'
      })
      .toBeGreaterThan(0)
  })

  test('点击结束任务后浏览器进程退出且界面反馈停止', async () => {
    await page.getByRole('button', { name: START_BUTTON, exact: false }).click()
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeVisible({
      timeout: 20_000
    })
    await expect
      .poll(() => countProcessesByExe(chromiumPath!), { timeout: 30_000 })
      .toBeGreaterThan(0)

    // 尽快点“结束任务”（仅在 RUNNING 状态出现于运行浮层内）
    await page.getByRole('button', { name: STOP_BUTTON, exact: false }).click()

    // 浏览器进程随停止而退出
    await expect
      .poll(() => countProcessesByExe(chromiumPath!), {
        timeout: 30_000,
        message: '等待 Chromium 进程随停止而退出'
      })
      .toBe(0)

    // UI 反馈：运行浮层关闭
    await expect(page.getByRole('button', { name: STOP_BUTTON, exact: false })).toBeHidden({
      timeout: 10_000
    })
  })
})
