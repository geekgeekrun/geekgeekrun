import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import { resolveTestChromiumPath, readLastUsedBrowserRecord } from './fixtures/browser-runtime'

/**
 * 浏览器助手（自动检测）E2E。
 *
 * 背景：应用自身的自动检测走 find-chrome-bin，它在 Windows 上只找“真正的 Google
 * Chrome（主版本 ≥ EXPECT_CHROMIUM_BUILD_ID 主版本 + 1）”，不认 Edge；但会优先读
 * 环境变量 CHROMIUM_EXECUTABLE_PATH。因此本用例把该变量指向 Playwright 自带的
 * Chromium —— 这就是在“驱动应用真实的浏览器自动检测”，而非硬塞路径。
 *
 * 首启时 BootstrapSplash 会调用 pre-enter-setting-ui → getAnyAvailablePuppeteerExecutable
 * → 命中 CHROMIUM_EXECUTABLE_PATH → saveLastUsedAndAvailableBrowserInfo 落盘。
 * 断言该 last-used-browser-record 被正确写入，即证明浏览器助手的“自动检测 + 持久化”
 * 端到端可用。
 *
 * 前置：pnpm --filter geekgeekrun-ui build:unpack（打包产物）+ 桌面环境 +
 *       npx playwright install chromium。缺任一则本用例自动跳过。
 *
 * 注意：若 Playwright 的 Chromium 主版本低于应用要求（EXPECT_CHROMIUM_BUILD_ID 主版本+1），
 *       find-chrome-bin 的版本门槛可能拒绝它，导致不落盘。此时把 CHROMIUM_EXECUTABLE_PATH
 *       指向一个满足版本要求的真实 Chrome 即可。
 */
const chromiumPath = resolveTestChromiumPath()

test.describe('浏览器助手：自动检测', () => {
  test.skip(!chromiumPath, '需要 Playwright Chromium：npx playwright install chromium')

  test('首启自动检测到可用浏览器并持久化 last-used-browser-record', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    // 关键：用应用自身的浏览器解析逻辑（find-chrome-bin 读 CHROMIUM_EXECUTABLE_PATH）
    const app = await launchApp(runtimeDir, { CHROMIUM_EXECUTABLE_PATH: chromiumPath! })
    try {
      const recordPath = path.join(runtimeDir, 'storage', 'last-used-browser-record')
      await expect
        .poll(() => fs.existsSync(recordPath), {
          timeout: 30_000,
          message: '等待浏览器助手把 last-used-browser-record 写入运行时目录'
        })
        .toBe(true)

      const record = readLastUsedBrowserRecord(runtimeDir)
      expect(record?.executablePath).toBe(chromiumPath)
      // CONFIG_VERSION 必须为 2，否则应用读回时会判为失效并删除
      expect(record?.version).toBe('2')
    } finally {
      await closeApp(app)
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true })
      } catch {
        // 后台进程可能短暂占用，清理失败可忽略
      }
    }
  })
})
