## 1. 依赖与脚手架

- [ ] 1.1 在试点包 `launch-bosszhipin-login-page-with-preload-extension` 引入 `playwright` 与 `playwright-extra`（Puppeteer 依赖保持不动）
- [ ] 1.2 安装 Playwright 浏览器：Chromium 与 Firefox（`playwright install chromium firefox`）
- [ ] 1.3 确认 workspace/pnpm 下 `playwright-extra` 能复用现有 `puppeteer-extra-plugin-stealth`

## 2. Playwright 浏览器基座（与 Puppeteer 并存）

- [ ] 2.1 新建 `initBrowser`（Playwright 版）：以 `playwright-extra` 的 `chromium`/`firefox` 装配 `StealthPlugin()`，参数化选择浏览器
- [ ] 2.2 将 `laodeng` 改写为 playwright-extra 插件（新文件/新变体，不改原 CJS 插件）：toString/console 劫持逻辑保留，注入入口 `evaluateOnNewDocument` → `addInitScript`
- [ ] 2.3 用 Playwright 原生 `newContext({ userAgent })` 替代 `anonymize-ua`（显式 UA、保留真实平台 token）

## 3. 页面工具端口到 Playwright

- [ ] 3.1 `blockNavigation`：`page.setRequestInterception`+`page.on('request')` → `page.route`，用 `request.isNavigationRequest()` + 主框架判定，`route.abort()/continue()`，保留 `dispose()`
- [ ] 3.2 `setDomainLocalStorage`：`browser.newPage()`+`r.respond` → `context.newPage()`+`route.fulfill`，`page.evaluate` 注入 localStorage
- [ ] 3.3 `waitForPage`：基于 `context.pages()` / `context.on('page')` 重写轮询/事件等待

## 4. 试点接线：登录采集

- [ ] 4.1 用 Playwright 基座接入登录启动器：启动 → 导航 zhipin → 等待登录 → 采集
- [ ] 4.2 凭据采集改用 `context.cookies()`（不依赖 EditThisCookie 扩展），localStorage 一并采集
- [ ] 4.3 采集结果按现有存储格式落盘（对齐 `boss-cookies.json` / `boss-local-storage.json` 的字段与 sameSite 形态）

## 5. 验证（多浏览器 + 反检测）

- [ ] 5.1 Chromium：完成一次登录采集，反检测自检通过（`navigator.webdriver` 未暴露、原生 `toString` 无泄漏）
- [ ] 5.2 Firefox：完成一次登录采集并做同样反检测自检，记录 stealth 覆盖差异
- [ ] 5.3 核对两浏览器采集的凭据可被现有读取逻辑正常消费（格式一致）
- [ ] 5.4 运行 `openspec validate pilot-playwright-migration --type change --strict` 通过
- [x] 5.5 固定迁移前对照基准（见 `baseline.md`：单测 609、E2E 41 全绿 @ `69f10b8`）
- [ ] 5.6 迁移后按 `baseline.md` 复跑单测 + E2E，对照仍全绿（红点须逐条归因）

## 6. 结论与收尾

- [ ] 6.1 在 `design.md` 追加 go/no-go 结论（反检测有效性、跨浏览器可行性、工作量估算）
- [ ] 6.2 若 go：登记后续全量迁移 backlog（DOWNLOAD_DEPENDENCIES/浏览器管理、开聊核心、UI 各 flow、移除 Puppeteer 与 2 个 patch）到 `openspec/KNOWN-ISSUES.md` 或新变更提案
- [ ] 6.3 归档后更新相关记录
