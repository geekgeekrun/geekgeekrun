## 1. 依赖与脚手架

- [x] 1.1 在试点包 `launch-bosszhipin-login-page-with-preload-extension` 引入 `playwright` 与 `playwright-extra`（Puppeteer 依赖保持不动）
- [x] 1.2 安装 Playwright 浏览器：Chromium 与 Firefox（已装 chromium + firefox v1532）
- [x] 1.3 确认 workspace/pnpm 下 `playwright-extra` 能复用现有 `puppeteer-extra-plugin-stealth`（自检脚本在两浏览器均经 playwright-extra 装配 StealthPlugin 成功运行）

## 2. Playwright 浏览器基座（与 Puppeteer 并存）

- [x] 2.1 新建 `initBrowser`（Playwright 版）：以 `playwright-extra` 的 `chromium`/`firefox` 装配 `StealthPlugin()`，参数化选择浏览器（`init-browser.mjs`）
- [x] 2.2 将 `laodeng` 改写为 Playwright 变体（`laodeng/playwright.mjs`，不改原 CJS 插件）：toString/console 劫持逻辑保留，注入入口 `evaluateOnNewDocument` → `context.addInitScript`（实现偏差见 design「实现说明」）
- [x] 2.3 用 Playwright 原生 `newContext({ userAgent })` 替代 `anonymize-ua`（显式 UA + `sanitizeUserAgent` 剥离 Headless，缺省用原生非 headless UA 保留真实平台 token）

## 3. 页面工具端口到 Playwright

- [x] 3.1 `blockNavigation`：`page.route('**/*')` + `route.abort()/continue()`，用 `request.isNavigationRequest()` + 主框架判定，保留 `dispose()`（`utils/playwright/block-navigation.mjs` + 单测）
- [x] 3.2 `setDomainLocalStorage`：`context.newPage()` + `route.fulfill`，`page.evaluate` 注入 localStorage（`utils/playwright/local-storage.mjs` + 单测）
- [x] 3.3 `waitForPage`：基于 `context.pages()` + `context.on('page')` 重写轮询/事件等待（`utils/playwright/wait.mjs` + 单测）

## 4. 试点接线：登录采集

- [x] 4.1 用 Playwright 基座接入登录启动器：`login-playwright.mjs` 的 `mainWithPlaywright`（启动 → 导航 zhipin → 等待登录 → 采集，与 Puppeteer 版 `index.mjs`/`main` 并存）；另加 `run-login.mjs` 作为人工验收 CLI 入口（`node run-login.mjs [chromium|firefox]`）
- [x] 4.2 凭据采集改用 `context.cookies()`（不依赖 EditThisCookie 扩展），localStorage 一并采集
- [x] 4.3 采集结果按现有存储格式落盘（对齐 `boss-cookies.json` 数组 / `boss-local-storage.json` 扁平 kv；Playwright cookie 为现有消费方所需字段的兼容子集）

## 5. 验证（多浏览器 + 反检测）

- [ ] 5.1 Chromium：完成一次**真实 zhipin 登录采集**（需人工扫码 + 真实网络，无法自动化）。反检测自检部分已自动化通过（本地 data: 页：webdriver 未暴露、laodeng toString 无泄漏）
- [ ] 5.2 Firefox：完成一次真实登录采集（同上，需人工）。反检测自检部分已通过；**已记录 stealth 覆盖差异**：`user-agent-override` evasion 在 Firefox 抛错（CDP 专属，非致命，见 design）
- [ ] 5.3 核对两浏览器采集的凭据可被现有读取逻辑正常消费（依赖 5.1/5.2 的真实采集产物）
- [ ] 5.4 运行 `openspec validate pilot-playwright-migration --type change --strict` 通过
- [x] 5.5 固定迁移前对照基准（见 `baseline.md`：单测 609、E2E 41 全绿 @ `69f10b8`）
- [ ] 5.6 迁移后按 `baseline.md` 复跑单测 + E2E，对照仍全绿（红点须逐条归因）

## 6. 结论与收尾

- [ ] 6.1 在 `design.md` 追加 go/no-go 结论（反检测有效性、跨浏览器可行性、工作量估算）
- [ ] 6.2 若 go：登记后续全量迁移 backlog（DOWNLOAD_DEPENDENCIES/浏览器管理、开聊核心、UI 各 flow、移除 Puppeteer 与 2 个 patch）到 `openspec/KNOWN-ISSUES.md` 或新变更提案
- [ ] 6.3 归档后更新相关记录
