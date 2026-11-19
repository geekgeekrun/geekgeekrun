import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'

/**
 * XMind 批次 D（首启用户协议页）+ E（更新提示）。
 *
 * D（首启协议）：
 *   - 删掉同意标志使协议窗口出现，验证：
 *     · 未读完点“同意”→ 提示、不关闭；
 *     · 全部勾选点“同意”→ 通过、关闭、并写入同意标志（下次不再弹）；
 *     · 点“退出程序”（不同意）→ 协议窗口关闭、且不写入同意标志（下次仍会弹）。
 *   - 保留同意标志时验证协议窗口不出现、直接进入应用（跳过路径反向验证）。
 * E（更新提示）：更新 store 懒加载时 invoke('check-update')；打桩返回新版本后 reload（重置
 *   Pinia），进入 main-layout，验证左下角出现「最新版本」提示。
 */

const AGREE_BTN = /决定继续使用本程序/

test.describe('首启用户协议页（非 BOSS）', () => {
  test.describe.configure({ mode: 'serial' })
  let runtimeDir: string
  let app: ElectronApplication
  let noticeWin: Page

  test.beforeEach(async () => {
    runtimeDir = createIsolatedRuntimeDir()
    // 关键：删掉首启同意标志，让首启协议窗口出现
    fs.rmSync(path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag'), { force: true })
    app = await launchApp(runtimeDir)
    await app.firstWindow()
    // 首启协议窗口是独立窗口，在所有窗口中按内容找到它
    await expect
      .poll(
        async () => {
          for (const w of app.windows()) {
            try {
              if ((await w.getByRole('button', { name: AGREE_BTN }).count()) > 0) {
                noticeWin = w
                return true
              }
            } catch {
              // 窗口可能正在导航
            }
          }
          return false
        },
        { timeout: 30_000, intervals: [500], message: '等待首启协议窗口出现' }
      )
      .toBe(true)
    await noticeWin.waitForLoadState('domcontentloaded')
  })

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  test('有未勾选项时点“同意”给出提示', async () => {
    await noticeWin.getByRole('button', { name: AGREE_BTN }).click()
    // 协议正文与提示都在 landing-page 的 iframe 内，宿主窗口只有底部按钮栏。
    await expect(
      noticeWin.frameLocator('iframe').locator('.el-message', { hasText: /没有读完|打勾/ })
    ).toBeVisible({ timeout: 10_000 })
    // 未通过：协议窗口仍在
    expect(noticeWin.isClosed()).toBe(false)
  })

  test('勾选全部条目后点“同意”通过、关闭协议窗口并写入同意标志', async () => {
    const flagPath = path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag')
    // beforeEach 已删除标志，确认起点确实不存在
    expect(fs.existsSync(flagPath)).toBe(false)

    // 勾选全部 el-checkbox（原生 input 视觉隐藏，点 label；都在协议 iframe 内）
    const boxes = noticeWin.frameLocator('iframe').locator('label.el-checkbox')
    const count = await boxes.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
      await boxes.nth(i).click()
    }
    const closed = noticeWin.waitForEvent('close', { timeout: 15_000 })
    await noticeWin.getByRole('button', { name: AGREE_BTN }).click()
    await closed // 通过后协议窗口关闭
    expect(noticeWin.isClosed()).toBe(true)

    // 同意 → 主进程 createFirstLaunchNoticeApproveFlag() 落盘（内容为构建版本号），
    // 从而下次启动 pre-enter-setting-ui 跳过协议窗口
    await expect
      .poll(() => fs.existsSync(flagPath), { timeout: 10_000, intervals: [200] })
      .toBe(true)
    expect(fs.readFileSync(flagPath, 'utf-8').trim().length).toBeGreaterThan(0)
  })

  test('点击“退出程序”（不同意）→ 协议窗口关闭且不写入同意标志', async () => {
    const flagPath = path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag')
    // 不同意 → renderer window.close() → 主进程 waitForUserApproveAgreement reject(USER_CANCELLED)。
    // 说明：产品语义为随后 app.exit(0)，但打包多进程模型（守护进程自拉起，见 fixtures 注释）
    // 下 Playwright 跟踪到的进程未必是执行 app.exit 的那个，整树退出不便稳定断言；
    // 这里断言可靠且有意义的“不同意”契约：协议窗口关闭、且未落盘同意标志（下次仍会弹）。
    const winClosed = noticeWin.waitForEvent('close', { timeout: 20_000 })
    await noticeWin.getByRole('button', { name: '退出程序' }).click()
    await winClosed
    expect(noticeWin.isClosed()).toBe(true)
    // 未同意：不写入同意标志（与“同意”路径相反）
    await new Promise((r) => setTimeout(r, 1500)) // 给潜在的落盘留出时间窗，确认确实不写
    expect(fs.existsSync(flagPath)).toBe(false)
  })
})

test.describe('首启协议：已同意过则不再弹窗（非 BOSS）', () => {
  let runtimeDir: string
  let app: ElectronApplication

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  test('存在同意标志时不弹协议窗口，直接进入应用', async () => {
    // createIsolatedRuntimeDir 默认已写入 ui-first-launch-notice-flag
    runtimeDir = createIsolatedRuntimeDir()
    expect(fs.existsSync(path.join(runtimeDir, 'storage', 'ui-first-launch-notice-flag'))).toBe(true)

    app = await launchApp(runtimeDir)
    const win = await app.firstWindow()

    // 能路由进入主界面（配置页出现“仅保存配置”），证明已越过首启协议门槛
    await expect
      .poll(
        async () => {
          await win.evaluate(() => {
            const h = '#/main-layout/GeekAutoStartChatWithBoss'
            if (window.location.hash !== h) window.location.hash = h
          })
          return win.getByRole('button', { name: '仅保存配置' }).count()
        },
        { timeout: 30_000, intervals: [400], message: '等待进入配置页' }
      )
      .toBeGreaterThan(0)

    // 且没有任何窗口是首启协议窗
    for (const w of app.windows()) {
      expect(await w.getByRole('button', { name: AGREE_BTN }).count()).toBe(0)
    }
  })
})

test.describe('更新提示（非 BOSS）', () => {
  let runtimeDir: string
  let app: ElectronApplication
  let win: Page

  test.afterEach(async () => {
    if (app) await closeApp(app)
    try {
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })

  test('check-update 返回新版本时左下角出现“最新版本”提示', async () => {
    runtimeDir = createIsolatedRuntimeDir()
    app = await launchApp(runtimeDir)
    win = await app.firstWindow()

    // 打桩 check-update 返回一个新版本
    await app.evaluate(({ ipcMain }) => {
      try {
        ipcMain.removeHandler('check-update')
      } catch {
        // ignore
      }
      ipcMain.handle('check-update', async () => ({
        releaseVersion: '99.99.99',
        releasePageUrl: 'https://example.com/release',
        assetUrl: 'https://example.com/asset',
        releaseNote: 'note'
      }))
    })

    // reload 重置 Pinia，使 update store 在打桩之后重新初始化（懒加载 checkUpdate）
    await win.reload()
    await expect
      .poll(
        async () => {
          await win.evaluate(() => {
            const h = '#/main-layout/GeekAutoStartChatWithBoss'
            if (window.location.hash !== h) window.location.hash = h
          })
          return win.getByText('最新版本').count()
        },
        { timeout: 30_000, intervals: [400], message: '等待更新提示出现' }
      )
      .toBeGreaterThan(0)

    await expect(win.getByText(/最新版本[:：]?\s*99\.99\.99/)).toBeVisible()
  })
})
