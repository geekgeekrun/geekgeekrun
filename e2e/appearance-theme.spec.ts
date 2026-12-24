import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'

/**
 * 外观主题：设置页切换、localStorage/主进程镜像持久化、窗口背景色与重启后恢复。
 *
 * 不依赖操作系统当前深浅色：手动选择「明亮/暗色」后断言确定值；「跟随系统」只断言
 * 存储与主进程镜像切到 system，不假定系统主题。
 */
test.describe('外观主题', () => {
  test.describe.configure({ mode: 'serial' })

  test('设置页切换明暗模式：持久化、窗口背景色与重启后保持', async () => {
    test.setTimeout(180_000)
    const runtimeDir = createIsolatedRuntimeDir()
    let app = await launchApp(runtimeDir)
    try {
      let win = await app.firstWindow()
      await win.waitForFunction(() => window.location.hash.includes('/main-layout/'), null, {
        timeout: 45_000
      })
      await win.waitForTimeout(800)

      // 从左侧导航进入「其他设置」
      await win.locator('a', { hasText: '其他设置' }).first().click()
      await win.waitForURL(/#\/main-layout\/OtherSettings/)
      await expect(win.getByText('外观', { exact: true })).toBeVisible()

      const mirrorPath = path.join(runtimeDir, 'electron-user-data', 'appearance-theme.json')

      const readThemeState = () =>
        win.evaluate(() => ({
          dark: document.documentElement.classList.contains('dark'),
          colorScheme: document.documentElement.style.colorScheme,
          stored: localStorage.getItem('geekgeekrun-color-scheme')
        }))
      const windowBackgrounds = () =>
        app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().map((w) => w.getBackgroundColor().toLowerCase())
        )
      const mirrorScheme = () => JSON.parse(fs.readFileSync(mirrorPath, 'utf-8')).scheme as string
      const nativeThemeState = () =>
        app.evaluate(({ nativeTheme }) => ({
          themeSource: nativeTheme.themeSource,
          shouldUseDarkColors: nativeTheme.shouldUseDarkColors
        }))

      // 明亮
      await win.getByText('明亮', { exact: true }).click()
      await expect
        .poll(readThemeState, { message: '切换到明亮模式' })
        .toEqual({ dark: false, colorScheme: 'light', stored: 'light' })
      expect(mirrorScheme()).toBe('light')
      expect((await windowBackgrounds()).every((c) => c === '#ffffff')).toBe(true)
      await expect
        .poll(nativeThemeState, { message: '明亮模式同步原生标题栏主题' })
        .toMatchObject({ themeSource: 'light' })

      // 暗色
      await win.getByText('暗色', { exact: true }).click()
      await expect
        .poll(readThemeState, { message: '切换到暗色模式' })
        .toEqual({ dark: true, colorScheme: 'dark', stored: 'dark' })
      expect(mirrorScheme()).toBe('dark')
      await expect
        .poll(async () => (await windowBackgrounds()).every((c) => c === '#141414'), {
          message: '暗色模式下主窗口背景色同步为 #141414'
        })
        .toBe(true)
      await expect
        .poll(nativeThemeState, { message: '暗色模式同步原生标题栏主题' })
        .toEqual({ themeSource: 'dark', shouldUseDarkColors: true })

      // 跟随系统（不假定 OS 当前主题）
      await win.getByText('跟随系统', { exact: true }).click()
      await expect
        .poll(readThemeState, { message: '切换到跟随系统' })
        .toMatchObject({ stored: 'system' })
      expect(mirrorScheme()).toBe('system')
      await expect
        .poll(nativeThemeState, { message: '跟随系统模式切回 system 原生主题' })
        .toMatchObject({ themeSource: 'system' })

      // 再切回暗色，验证重启后保持
      await win.getByText('暗色', { exact: true }).click()
      await expect.poll(mirrorScheme, { message: '重启前写入暗色镜像' }).toBe('dark')

      // 正常关窗退出，让 Chromium 把 localStorage 刷盘（closeApp 是强杀）
      const closed = app.waitForEvent('close').catch(() => {})
      await win.evaluate(() => window.close())
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, 5_000))])

      app = await launchApp(runtimeDir)
      win = await app.firstWindow()
      await win.waitForLoadState('domcontentloaded')
      await win.waitForFunction(() => window.location.hash.includes('/main-layout/'), null, {
        timeout: 45_000
      })
      await expect
        .poll(
          () =>
            win.evaluate(() => ({
              dark: document.documentElement.classList.contains('dark'),
              colorScheme: document.documentElement.style.colorScheme,
              stored: localStorage.getItem('geekgeekrun-color-scheme')
            })),
          { message: '重启后本应恢复暗色模式' }
        )
        .toEqual({ dark: true, colorScheme: 'dark', stored: 'dark' })
      expect((await windowBackgrounds()).every((c) => c === '#141414')).toBe(true)
      expect(await nativeThemeState()).toEqual({
        themeSource: 'dark',
        shouldUseDarkColors: true
      })
    } finally {
      await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        /* ignore */
      }
    }
  })
})
