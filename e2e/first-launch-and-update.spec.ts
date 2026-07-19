import { test, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'

/**
 * XMind 批次 D（首启用户协议页）+ E（更新提示）。
 *
 * D：现有夹具会预置首启同意标志以跳过该窗口；这里删掉标志，使首启协议窗口出现，
 *    验证「未读完点同意→提示」「全部勾选点同意→通过并关闭」。
 * E：更新 store 懒加载时 invoke('check-update')；打桩返回新版本后 reload（重置 Pinia），
 *    进入 main-layout，验证左下角出现「最新版本」提示。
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
    await expect(
      noticeWin.locator('.el-message', { hasText: /没有读完|打勾/ })
    ).toBeVisible({ timeout: 10_000 })
    // 未通过：协议窗口仍在
    expect(noticeWin.isClosed()).toBe(false)
  })

  test('勾选全部条目后点“同意”通过并关闭协议窗口', async () => {
    // 勾选全部 el-checkbox（原生 input 视觉隐藏，点 label）
    const boxes = noticeWin.locator('label.el-checkbox')
    const count = await boxes.count()
    expect(count).toBeGreaterThan(0)
    for (let i = 0; i < count; i++) {
      await boxes.nth(i).click()
    }
    const closed = noticeWin.waitForEvent('close', { timeout: 15_000 })
    await noticeWin.getByRole('button', { name: AGREE_BTN }).click()
    await closed // 通过后协议窗口关闭
    expect(noticeWin.isClosed()).toBe(true)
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
