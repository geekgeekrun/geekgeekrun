import { defineConfig } from '@playwright/test'

/**
 * Playwright E2E 配置 —— 针对 Electron 桌面应用（packages/ui）。
 *
 * 运行前提（重要）：
 *  1. 必须先出**打包产物**：`pnpm --filter geekgeekrun-ui build:unpack`。
 *     只跑 `build`（electron-vite 产物 out/{main,preload,renderer}/）不够——生产版主进程
 *     启动时 `await launchDaemon()`，守护进程靠 `spawn(process.argv[0], ['--mode=launchDaemon'])`
 *     自拉起，这只在打包可执行文件下成立；裸 `electron out/main/index.js` 下 argv[0] 是
 *     electron 本身，子进程打印用法即退出 → 握手不完成 → 主窗口永不创建 →
 *     每个用例都卡在 `electronApplication.firstWindow` 超时。详见 e2e/fixtures/electron-app.ts。
 *     产物路径非默认时（如 Apple Silicon 的 dist/mac-arm64/）可用 `GGR_E2E_APP_PATH` 显式指定。
 *  2. 需要有可用的图形/桌面环境（Electron 会真正拉起窗口）。
 *     纯 headless / 无显示的 CI 沙箱可能无法启动 GUI。
 *  3. `e2e/anti-detection.spec.ts` 直接使用 Playwright 自带浏览器（不经 Electron），
 *     需 `npx playwright install chromium firefox`。
 *
 * 运行：`pnpm test:e2e`
 */
export default defineConfig({
  testDir: './e2e',
  // 兜底清掉本轮遗留的应用进程（守护进程 detached 起、可能晚于单用例清扫才出现）
  globalTeardown: './e2e/fixtures/global-teardown.ts',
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
