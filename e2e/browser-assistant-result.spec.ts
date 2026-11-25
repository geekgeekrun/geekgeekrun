import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchStandaloneMode, closeApp } from './fixtures/electron-app'

const seedDegradedRecord = (runtimeDir: string) => {
  const storageDir = path.join(runtimeDir, 'storage')
  fs.mkdirSync(storageDir, { recursive: true })
  fs.writeFileSync(
    path.join(storageDir, 'last-used-browser-record'),
    [process.execPath, '360 安全浏览器 16.1.2552.64', '3', 'chromium', 'degraded'].join('\n')
  )
}

test.describe('浏览器助手：结果与降级提示', () => {
  test('展示降级检测结果，且不提供非 Chromium 引擎', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    let app
    try {
      seedDegradedRecord(runtimeDir)
      app = await launchStandaloneMode(runtimeDir, 'browserAssistant')
      const win = await app.firstWindow({ timeout: 30_000 })
      await win.waitForLoadState('domcontentloaded')

      await expect(win.getByText(/已检测到：360 安全浏览器/)).toBeVisible({
        timeout: 10_000
      })
      await expect(win.getByText('降级可用')).toBeVisible()
      await expect(win.getByText('该浏览器内核版本低于推荐值')).toBeVisible()
      await expect(win.locator('.el-radio-button')).toHaveCount(0)

      await win
        .getByText('如果要手动选择浏览器，可选择的浏览器有哪些？对于浏览器有什么要求？')
        .click()
      await expect(win.getByText(/本程序目前仅支持 Chromium 内核浏览器/)).toBeVisible()
    } finally {
      if (app) await closeApp(app)
      fs.rmSync(runtimeDir, { recursive: true, force: true })
    }
  })
})
