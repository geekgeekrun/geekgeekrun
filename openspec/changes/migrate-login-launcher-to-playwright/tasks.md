## 1. 前置

- [ ] 1.1 补 `packages/geek-auto-start-chat-with-boss/package.json` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（`workspace:*`），`pnpm install` 链接后确认其 `index.mjs`/`runtime-file-utils.mjs` 可独立解析（KI-9）
- [ ] 1.2 （建议前置）先 `/opsx:archive pilot-playwright-migration`，使「Playwright 试点浏览器基座」requirement 进入 main specs，便于本变更直接演进

## 2. 反检测基座正式化

- [ ] 2.1 稳定化 `utils/playwright/*`、`laodeng/playwright.mjs`、`launch-bosszhipin-.../init-browser.mjs` 的位置/命名/职责（去「试点」措辞、补 JSDoc/README），保持对外 API 稳定
- [ ] 2.2 补齐 Firefox 自研 evasion 集：在已有 `navigator.webdriver` 基础上，评估并补 UA/navigator/WebGL 等 Chromium-only evasion 的 Firefox 等价（按检测面增量取舍）
- [ ] 2.3 反检测自检转常驻用例：把 `anti-detection-selfcheck` 沉淀为可重复运行的跨浏览器（Chromium+Firefox）检查，纳入测试/脚本作为回归门

## 3. 登录启动器默认 Playwright

- [ ] 3.1 登录采集默认走 Playwright 基座（`context.cookies()` + `toAppCookieList` 补 `session` + localStorage），落盘 `boss-cookies.json`/`boss-local-storage.json` 契约不变
- [ ] 3.2 Puppeteer 路径处理：按决策 3 保留为可选回退或移除该包内 Puppeteer 用法（apply 时依回退需求确认）
- [ ] 3.3 `run-login`/调用入口对齐默认引擎（默认 Playwright、可选 `--engine`）

## 4. 验收与回归

- [ ] 4.1 反检测自检在 Chromium/Firefox 均 PASS（自动化）
- [ ] 4.2 Chromium：真实 zhipin 登录采集 + 凭据被应用消费（人工，沿用试点方式）
- [ ] 4.3 Firefox：真实 zhipin 登录采集 + 凭据被应用消费（人工）
- [ ] 4.4 按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E，对照全绿（红点逐条归因）
- [ ] 4.5 运行 `openspec validate migrate-login-launcher-to-playwright --type change --strict` 通过

## 5. 收尾

- [ ] 5.1 更新 `browser-automation`/`session-login` specs，移除 pilot 的「试点」requirement、收敛为正式（本变更或另起收尾变更）
- [ ] 5.2 归档后更新相关记录
