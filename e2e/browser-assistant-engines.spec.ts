import { test, expect, type ElectronApplication } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchStandaloneMode, closeApp } from './fixtures/electron-app'

const waitForAppExit = async (app: ElectronApplication) => {
  await expect
    .poll(
      () => {
        try {
          app.process()
          return false
        } catch {
          return true
        }
      },
      { timeout: 10_000, message: '等待浏览器助手进程退出' }
    )
    .toBe(true)
}

const seedRecord = (
  runtimeDir: string,
  lines: { executablePath: string; browser: string; engine: string; compatibility: string }
) => {
  const storageDir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(storageDir, { recursive: true })
  fs.writeFileSync(
    path.join(storageDir, 'last-used-browser-record'),
    [lines.executablePath, lines.browser, '3', lines.engine, lines.compatibility].join('\n')
  )
}

test.describe('浏览器助手：引擎选择与结果展示', () => {
  test('展示检测结果、降级警告与三种引擎', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: ElectronApplication | undefined
    try {
      // 用测试进程自身作为「可执行文件」，只为让记录读取通过存在性校验
      seedRecord(runtimeDir, {
        executablePath: process.execPath,
        browser: '360 安全浏览器 16.1.2552.64',
        engine: 'chromium',
        compatibility: 'degraded'
      })

      app = await launchStandaloneMode(runtimeDir, 'browserAssistant')
      const win = await app.firstWindow({ timeout: 30_000 })
      await win.waitForLoadState('domcontentloaded')

      await expect(win.locator('.el-radio-button')).toHaveCount(3, { timeout: 15_000 })
      await expect(win.getByText(/已检测到：360 安全浏览器/)).toBeVisible({ timeout: 10_000 })
      await expect(win.getByText('降级可用')).toBeVisible()
      await expect(win.getByText('该浏览器内核版本低于推荐值')).toBeVisible()
      await expect(win.getByText('Firefox / WebKit 支持哪些功能？')).toBeVisible()
    } finally {
      if (app) await closeApp(app)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })

  test('选择 Firefox、下载并保存引擎偏好与记录', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app: ElectronApplication | undefined
    try {
      app = await launchStandaloneMode(runtimeDir, 'browserAssistant', undefined, {
        extraEnv: { GEEKGEEKRUN_PLAYWRIGHT_DOWNLOAD_MOCK: '1' }
      })
      const win = await app.firstWindow({ timeout: 30_000 })
      await win.waitForLoadState('domcontentloaded')

      await expect(win.locator('.el-radio-button')).toHaveCount(3, { timeout: 15_000 })
      await win.locator('.el-radio-button').filter({ hasText: 'Firefox' }).click()
      await expect(
        win.getByText('自动开聊目前仍只支持 Chromium 内核浏览器', { exact: true })
      ).toBeVisible({
        timeout: 10_000
      })
      await expect(win.getByRole('button', { name: /下载 Firefox/ })).toBeVisible()
      await win.getByRole('button', { name: /下载 Firefox/ }).click()

      await expect(win.getByText('浏览器下载成功')).toBeVisible({ timeout: 20_000 })
      await expect(win.locator('.el-input__inner').first()).toHaveValue(/mock-firefox/)

      await win.getByRole('button', { name: '确定' }).click()
      await waitForAppExit(app)

      expect(
        fs
          .readFileSync(path.join(runtimeDir, 'storage', 'playwright-browser-engine'), 'utf-8')
          .trim()
      ).toBe('firefox')
      const recordLines = fs
        .readFileSync(path.join(runtimeDir, 'storage', 'last-used-browser-record'), 'utf-8')
        .split('\n')
        .map((line) => line.trim())
      expect(recordLines[0]).toContain('mock-firefox')
      expect(recordLines[3]).toBe('firefox')
    } finally {
      if (app) await closeApp(app)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })
})
