import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, findWindow, launchApp, closeApp } from './fixtures/electron-app'
import {
  PROVIDED_BOSS_COOKIES,
  resolveTestChromiumPath,
  seedLastUsedBrowserRecord
} from './fixtures/browser-runtime'

/**
 * OOBE（2026-12-13-add-oobe-onboarding-wizard）Windows / Linux 平台验收。
 *
 * 目的：tasks.md 5.7 的 Windows 专项待验收项——原生 `modal: true` 分支、
 * 父窗口链路（Windows/Linux 不应出现 macOS 的透明点击遮罩）、整体运行。
 *
 * 本用例把关键窗口状态以 `[OOBE-ACCEPT]` 前缀打到日志，逐项给出 PASS/FAIL；
 * 任何断言失败都会让用例失败，因此退出码即可作为验收结论。
 *
 * 只在 Windows / Linux 上真正执行平台断言；macOS 走原有分支，不在这里重复。
 */
const chromePath = resolveTestChromiumPath()

test('平台验收：向导为原生 modal 且父窗口链路正确', async () => {
  test.skip(!chromePath, '需要 Playwright Chromium 来种子化浏览器记录')
  test.skip(process.platform === 'darwin', 'macOS 由 oobe-onboarding.spec.ts 的 macOS 分支覆盖')

  const runtimeDir = createIsolatedRuntimeDir()
  const storageDir = path.join(runtimeDir, 'storage')
  fs.rmSync(path.join(storageDir, 'ui-oobe-complete-flag'), { force: true })
  fs.writeFileSync(path.join(storageDir, 'ui-first-launch-notice-flag'), 'e2e')
  fs.writeFileSync(path.join(storageDir, 'boss-cookies.json'), JSON.stringify(PROVIDED_BOSS_COOKIES))
  seedLastUsedBrowserRecord(runtimeDir, chromePath!, 'Test Chromium')

  const app = await launchApp(runtimeDir)
  try {
    const mainWindow = await app.firstWindow()
    await mainWindow.waitForLoadState('domcontentloaded')
    const oobe = await findWindow(app, async (window) => window.url().includes('#/oobe'), {
      message: '等待首启配置向导窗口出现'
    })
    await expect(oobe.getByRole('heading', { name: '欢迎使用牛人快跑' })).toBeVisible({
      timeout: 20_000
    })

    const state = await app.evaluate(({ BrowserWindow, app: electronApp }) => {
      const win = BrowserWindow.getAllWindows().find((it) =>
        it.webContents.getURL().includes('#/oobe')
      )
      const parent = win?.getParentWindow() ?? null
      const focused = BrowserWindow.getFocusedWindow()
      return {
        electron: process.versions.electron,
        platform: process.platform,
        packaged: electronApp.isPackaged,
        appPath: electronApp.getAppPath(),
        windows: BrowserWindow.getAllWindows().map((it) => it.webContents.getURL()),
        title: win?.getTitle() ?? '',
        modal: win?.isModal() ?? null,
        visible: win?.isVisible() ?? null,
        hasParent: Boolean(parent),
        parentUrl: parent?.webContents.getURL() ?? '',
        parentEnabled: parent?.isEnabled() ?? null,
        parentFocusable: parent?.isFocusable() ?? null,
        parentModal: parent?.isModal() ?? null,
        focusedUrl: focused?.webContents.getURL() ?? ''
      }
    })
    const log = (name: string, ok: boolean, detail: string) =>
      console.log(`[OOBE-ACCEPT] ${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`)

    log('platform', true, `platform=${state.platform} electron=${state.electron} packaged=${state.packaged} appPath=${state.appPath}`)
    log('window-title', state.title.includes('配置向导'), `title=${JSON.stringify(state.title)}`)
    log('window-count', state.windows.length >= 2, `windows=${JSON.stringify(state.windows)}`)
    log('has-parent', state.hasParent, `parentUrl=${state.parentUrl}`)
    log('native-modal', state.modal === true, `isModal=${state.modal}`)
    log('native-modal-visible', state.visible === true, `isVisible=${state.visible}`)
    // 原生 modal 由窗口系统禁用父窗口（Windows 上 isEnabled=false 属预期），
    // 这里只记录；关键是应用没有手动 setEnabled(false) 或 setFocusable(false)。
    log('parent-enabled-info', true, `parent.isEnabled=${state.parentEnabled}（原生 modal 由窗口系统管理）`)
    log('parent-focusable', state.parentFocusable === true, `parent.isFocusable=${state.parentFocusable}`)
    log('parent-not-modal', state.parentModal === false, `parent.isModal=${state.parentModal}`)
    log('focused-is-oobe', state.focusedUrl.includes('#/oobe'), `focusedUrl=${state.focusedUrl}`)

    expect(state.title).toContain('配置向导')
    expect(state.hasParent).toBe(true)
    expect(state.modal).toBe(true)
    expect(state.visible).toBe(true)
    expect(state.parentFocusable).toBe(true)
    expect(state.parentModal).toBe(false)
    expect(state.focusedUrl).toContain('#/oobe')

    // 原生 modal 分支不应渲染 macOS 的透明点击遮罩；也不该留下禁用父窗口的痕迹。
    const blockerCount = await mainWindow.getByTestId('modal-parent-blocker').count()
    log('no-macos-overlay', blockerCount === 0, `blockerCount=${blockerCount}`)
    expect(blockerCount).toBe(0)

    // ---- 整体运行：跳过向导（欢迎页系统关闭链路 + 完成标志 + 进入主面板） ----
    await oobe.getByTestId('oobe-skip-onboarding').click()
    const dialog = oobe.locator('.el-message-box')
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('你确认要关闭此向导吗？')
    const confirm = dialog.getByRole('button', { name: '确认', exact: true })
    await expect(confirm).toHaveClass(/el-button--primary/)
    await confirm.click()
    await expect.poll(() => oobe.isClosed(), { timeout: 15_000 }).toBe(true)
    log('close-guard', true, '确认框出现且确认后向导关闭')
    expect(fs.existsSync(path.join(storageDir, 'ui-oobe-complete-flag'))).toBe(true)
    log('complete-flag', true, 'ui-oobe-complete-flag 已写入')
    await mainWindow.waitForURL(/#\/main-layout/, { timeout: 30_000 })
    log('main-layout', true, `mainWindow.url=${mainWindow.url()}`)

    // 关闭后父窗口恢复可交互、遮罩不残留。
    const after = await app.evaluate(({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows().map((it) => it.webContents.getURL())
      const main = BrowserWindow.getAllWindows().find((it) => it.webContents.getURL().includes('#/main-layout'))
      return {
        windows,
        mainEnabled: main?.isEnabled() ?? null,
        mainFocusable: main?.isFocusable() ?? null
      }
    })
    const afterBlocker = await mainWindow.getByTestId('modal-parent-blocker').count()
    log('after-close-windows', after.windows.every((url) => !url.includes('#/oobe')), `windows=${JSON.stringify(after.windows)}`)
    log('after-close-main', after.mainEnabled === true && after.mainFocusable === true, `enabled=${after.mainEnabled} focusable=${after.mainFocusable}`)
    log('after-close-no-overlay', afterBlocker === 0, `blockerCount=${afterBlocker}`)
    expect(after.windows.every((url) => !url.includes('#/oobe'))).toBe(true)
    expect(after.mainEnabled).toBe(true)
    expect(after.mainFocusable).toBe(true)
    expect(afterBlocker).toBe(0)
    console.log('[OOBE-ACCEPT] RESULT PASS 平台验收全部通过')
  } finally {
    await closeApp(app)
    fs.rmSync(runtimeDir, { recursive: true, force: true })
  }
})
