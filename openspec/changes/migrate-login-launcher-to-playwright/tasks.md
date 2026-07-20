## 0. 硬前置

- [ ] 0.1 先 `/opsx:archive pilot-playwright-migration`，使「Playwright 试点浏览器基座」requirement 进入 main specs（本变更 REMOVED 之的前提）

## 1. 前置

- [ ] 1.1 补 `packages/geek-auto-start-chat-with-boss/package.json` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（`workspace:*`），`pnpm install` 链接后确认其 `index.mjs`/`runtime-file-utils.mjs` 可独立解析（KI-9）

## 2. 反检测基座正式化

- [ ] 2.1 稳定化 `utils/playwright/*`、`laodeng/playwright.mjs`、`launch-bosszhipin-.../init-browser.mjs` 的位置/命名/职责（去「试点」措辞、补 JSDoc/README），保持对外 API 稳定
- [ ] 2.2 Firefox evasion **够用即止**：保留 `navigator.webdriver`，仅补登录采集实测所需；其余指纹面 evasion 留后续增量（不在本步追求完整）
- [ ] 2.3 反检测自检转常驻用例：把 `anti-detection-selfcheck` 沉淀为可重复运行的跨浏览器（Chromium+Firefox）检查，纳入测试/脚本作为回归门

## 3. 登录启动器仅走 Playwright（移除 Puppeteer）

- [ ] 3.1 登录采集仅走 Playwright 基座（`context.cookies()` + `toAppCookieList` 补 `session` + localStorage），落盘 `boss-cookies.json`/`boss-local-storage.json` 契约不变
- [ ] 3.2 **移除该包内 Puppeteer 用法（无回退）**：`index.mjs` 删除 Puppeteer 版 `main`/`initPuppeteer` 引用；EditThisCookie 扩展落地不再为登录所需（确认无其它用途后清理 `extract-zip`/扩展代码与相关 dep）
- [ ] 3.3 `run-login`/调用入口对齐（默认且仅 Playwright，`--engine` 仅在 chromium/firefox 间选择）；核对 UI/CLI 调用方改用 Playwright 入口不受影响

## 4. 验收与回归

- [ ] 4.1 反检测自检在 Chromium/Firefox 均 PASS（自动化）
- [ ] 4.2 Chromium：真实 zhipin 登录采集 + 凭据被应用消费（人工，沿用试点方式）
- [ ] 4.3 Firefox：真实 zhipin 登录采集 + 凭据被应用消费（人工）
- [ ] 4.4 按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E，对照全绿（红点逐条归因）
- [ ] 4.5 运行 `openspec validate migrate-login-launcher-to-playwright --type change --strict` 通过

## 5. 收尾（并入本变更）

- [ ] 5.1 `browser-automation` 移除 pilot「试点」requirement、收敛为正式（见 specs delta，随本变更归档生效）
- [ ] 5.2 归档后更新相关记录
