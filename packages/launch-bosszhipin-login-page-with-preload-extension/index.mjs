// 登录启动器入口。
//
// 迁移（migrate-login-launcher-to-playwright）：本包**仅走 Playwright**，已移除原
// Puppeteer 版 `main`（`initPuppeteer` + EditThisCookie 扩展登录）。登录采集统一由
// `login-playwright.mjs` 的 `mainWithPlaywright` 提供，此处仅做转出以保持包对外入口不变。
//
// 说明：`utils.mjs`（EditThisCookie 落地等）仍被未迁移的 UI 登录路径（LAUNCH_BOSS_SITE）
// 使用，保留不动；本文件不再引用它。
export { mainWithPlaywright, loginEventBus } from './login-playwright.mjs'
