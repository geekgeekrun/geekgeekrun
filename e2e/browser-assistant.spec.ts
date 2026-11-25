import { test, expect } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'
import { createIsolatedRuntimeDir, launchApp, closeApp } from './fixtures/electron-app'
import { resolveDetectableChromePath, readLastUsedBrowserRecord } from './fixtures/browser-runtime'

/**
 * 浏览器助手（自动检测）E2E。
 *
 * 背景：应用自身的自动检测按五级解析（运行时记录 → CfT 缓存 → 已验证清单 →
 * find-chrome-bin → 降级清单）。find-chrome-bin 只认**用户经官方渠道安装的 Google
 * Chrome**（主版本 ≥ EXPECT_CHROMIUM_BUILD_ID 主版本 + 1），并会优先读环境变量
 * CHROMIUM_EXECUTABLE_PATH。本用例把该变量指向一个检测器认可的 Chrome，
 * 从而“驱动应用真实的浏览器自动检测”，而非硬塞路径。
 *
 * 为什么不用 Playwright 自带的 Chromium（resolveTestChromiumPath）：那是 Chrome for
 * Testing，不属于该检测器的职责范围——用户不会手动装它，应用自管的那份也不经 find-chrome-bin
 * （走 @puppeteer/browsers 的 computeExecutablePath）。喂 CfT 会被版本正则拒绝，而此前该用例
 * 在 Windows 上能过纯属巧合（win32 分支读文件 VersionInfo，"for Testing" 被抹掉）。
 * 详见 fixtures/browser-runtime.ts 的 resolveDetectableChromePath 注释。
 *
 * 首启时 BootstrapSplash 会调用 pre-enter-setting-ui → getAnyAvailablePuppeteerExecutable
 * → 解析到可用浏览器（未命中已验证清单时由 find-chrome-bin 读 CHROMIUM_EXECUTABLE_PATH）
 * → saveLastUsedAndAvailableBrowserInfo 落盘。
 * 断言该 last-used-browser-record 被正确写入，即证明浏览器助手的“自动检测 + 持久化”
 * 端到端可用。
 *
 * 前置：pnpm --filter geekgeekrun-ui build:unpack（打包产物）+ 桌面环境 +
 *       本机装有满足版本门槛的 Google Chrome。缺任一则本用例自动跳过。
 */
const chromePath = await resolveDetectableChromePath()

test.describe('浏览器助手：自动检测', () => {
  test.skip(
    !chromePath,
    '需要本机装有满足版本门槛的 Google Chrome（应用的自动检测只认官方渠道安装的 Chrome）'
  )

  test('首启自动检测到可用浏览器并持久化 last-used-browser-record', async () => {
    const runtimeDir = createIsolatedRuntimeDir()
    // 关键：用应用自身的浏览器解析逻辑；未命中已验证清单时由 find-chrome-bin 读该环境变量
    const app = await launchApp(runtimeDir, {
      CHROMIUM_EXECUTABLE_PATH: chromePath!
    })
    try {
      const recordPath = path.join(runtimeDir, 'storage', 'last-used-browser-record')
      await expect
        .poll(() => fs.existsSync(recordPath), {
          timeout: 30_000,
          message: '等待浏览器助手把 last-used-browser-record 写入运行时目录'
        })
        .toBe(true)

      const record = readLastUsedBrowserRecord(runtimeDir)
      expect(record?.executablePath).toBe(chromePath)
      // CONFIG_VERSION 必须为 3，否则应用读回时会判为失效并删除
      expect(record?.version).toBe('3')
      expect(record?.engine).toBe('chromium')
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
