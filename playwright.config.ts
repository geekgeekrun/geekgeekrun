import { defineConfig } from '@playwright/test'

/**
 * Playwright E2E 配置 —— 针对 Electron 桌面应用（packages/ui）。
 *
 * 运行前提（重要）：
 *  1. 必须先构建 UI 产物：`pnpm --filter geekgeekrun-ui build`
 *     产物落在 packages/ui/out/{main,preload,renderer}/。
 *  2. 需要有可用的图形/桌面环境（Electron 会真正拉起窗口）。
 *     纯 headless / 无显示的 CI 沙箱可能无法启动 GUI。
 *
 * 运行：`pnpm test:e2e`
 */
export default defineConfig({
  testDir: './e2e',
  // Electron 单实例 + 隔离 HOME，串行执行避免相互干扰
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // 单个用例超时：Electron 冷启动 + 渲染需要一定时间
  timeout: 60_000,
  expect: {
    timeout: 15_000
  },
  reporter: [['list']],
  use: {
    // 失败时保留 trace，便于排查
    trace: 'retain-on-failure'
  }
})
