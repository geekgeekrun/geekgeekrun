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
 *  - 开聊：点击“保存配置，并开始求职！”→ 运行浮层显示“正在运行中” + puppeteer
 *    启动的 Chromium 进程出现。
 *  - 停止：点击“结束任务”→ 该 Chromium 进程退出 + 浮层关闭。
 *
 * 种子：last-used-browser-record 指向真实 Chromium（跳过版本门槛与助手窗口）、
 *      boss-cookies.json 用形状合法的非登录 cookie（过 cookie 格式门槛）。
 *
 * 状态：test.fixme —— 用真实打包产物跑通了前半程但卡在最后一步，待定位后转正。
 *
 * 已验证（在本机打包产物上真跑）：
 *  - 应用启动 → 首启 → 重定向到配置页；“保存配置，并开始求职！”可点击（表单默认即通过校验）；
 *  - 点击后运行浮层出现、状态显示“正在运行中”。
 *
 * 未通过（阻塞点）：运行浮层步骤停在“启动子进程”（👉，未 ✅），后续
 *  “Puppeteer 可执行程序检查/Cookie 格式检查/登录状态检查”均为 🕐，且始终未观察到
 *  puppeteer 启动的 Chromium 进程（countProcessesByExe 恒为 0）。即 daemon 拉起的
 *  worker 子进程未推进到启动浏览器。
 *
 * 诊断线索：
 *  - 独立运行打包产物的 worker 模式（geekgeekrun.exe --mode=geekAutoStartWithBossMain）
 *    进程本身能起（打印 NODE_ENV/argv），仅因无 GEEKGEEKRUND_PIPE_NAME 连不上 daemon；
 *  - 主进程/daemon 都正确继承了 GEEKGEEKRUN_HOME（日志落在临时目录、浏览器助手用例通过），
 *    但 worker 未在临时目录日志留下任何行；
 *  - 主进程曾因 config/ 缺失在 runtime-file-utils 模块加载期 ENOENT（已通过夹具预建 config/ 修复），
 *    但修复后 worker 仍卡在“启动子进程”。
 *  - 待查：daemon 拉起的 worker 是否继承 GEEKGEEKRUN_HOME/CHROMIUM_EXECUTABLE_PATH；
 *    未继承时 worker 会在自身 runtime 目录找不到浏览器 → 打开浏览器助手窗口并阻塞，
 *    正好表现为“启动子进程”不推进。（也可能是强杀导致 worker 日志未 flush 的观测假象。）
 *
 * 前置：pnpm --filter geekgeekrun-ui build:unpack + 桌面 + playwright chromium。
 */
const chromiumPath = resolveTestChromiumPath()

const START_BUTTON = '保存配置，并开始求职！'
const STOP_BUTTON = '结束任务'
const RUNNING_TEXT = '正在运行中'

// fixme：前半程已在真实打包产物上验证；worker→浏览器启动的最后一步待定位（见上）。
test.describe.fixme('自动开聊：开聊/停止生命周期', () => {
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

    // UI 反馈：运行浮层出现“正在运行中”
    await expect(page.getByText(RUNNING_TEXT)).toBeVisible({ timeout: 20_000 })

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
    await expect(page.getByText(RUNNING_TEXT)).toBeVisible({ timeout: 20_000 })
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
    await expect(page.getByText(RUNNING_TEXT)).toBeHidden({ timeout: 10_000 })
  })
})
