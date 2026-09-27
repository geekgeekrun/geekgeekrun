## 0. 硬前置

- [x] 0.1 先 `/opsx:archive pilot-playwright-migration`，使「Playwright 试点浏览器基座」requirement 进入 main specs（本变更 REMOVED 之的前提）

## 1. 前置

- [x] 1.1 补 `packages/geek-auto-start-chat-with-boss/package.json` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（`workspace:*`），`pnpm install` 链接后确认其 `index.mjs`/`runtime-file-utils.mjs` 可独立解析（KI-9）

## 2. 反检测基座正式化

- [x] 2.1 稳定化 `utils/playwright/*`、`laodeng/playwright.mjs`、`launch-bosszhipin-.../init-browser.mjs` 的位置/命名/职责（去「试点」措辞、补 JSDoc/README），保持对外 API 稳定
- [x] 2.2 Firefox evasion **够用即止**：保留 `navigator.webdriver`，仅补登录采集实测所需；其余指纹面 evasion 留后续增量（不在本步追求完整）
- [x] 2.3 反检测自检转常驻用例：把 `anti-detection-selfcheck` 沉淀为可重复运行的跨浏览器（Chromium+Firefox）检查，纳入测试/脚本作为回归门

## 3. 登录启动器仅走 Playwright（移除 Puppeteer）

> 浏览器供给决策：打包后**仅 Chromium**，经 `executablePath` 复用用户已装 Chrome（不依赖 Playwright 自带浏览器下载）；Firefox 打包内支持留待「浏览器管理」变更。

- [x] 3.1 登录采集仅走 Playwright 基座（`context.cookies()` + `toAppCookieList` 补 `session` + localStorage），落盘 `boss-cookies.json`/`boss-local-storage.json` 契约不变
- [x] 3.2 **移除该包内 Puppeteer 用法（无回退）**：`index.mjs` 删除 Puppeteer 版 `main`，改为 re-export `login-playwright` 的 `mainWithPlaywright`/`loginEventBus`；UI 调用方（`LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION.ts`）去掉 `initPuppeteer`、改用 `mainWithPlaywright({ browserType:'chromium', executablePath })`。（`utils.mjs`/EditThisCookie/`extract-zip` **保留**——仍被未迁移的 `LAUNCH_BOSS_SITE` 使用，非该包登录所需）
- [x] 3.3 `initBrowser` 支持 `executablePath`（仅 Chromium 生效）；`run-login` 默认 chromium、`--engine` 在 chromium/firefox 间选择；已核对无其它 `main`/`initPuppeteer` 调用方遗留

## 4. 验收与回归

- [x] 4.1 反检测自检在 Chromium/Firefox 均 PASS（自动化，`e2e/anti-detection.spec.ts`）
- [x] 4.2 Chromium：**打包产物**真实 zhipin 登录采集 + 凭据被应用消费（人工；重点验证 Playwright 在打包 Electron 子进程内经 `executablePath` 拉起用户 Chrome 可跑通）
- [x] 4.3 Firefox：打包内**暂不支持**（浏览器供给推迟到「浏览器管理」变更）；开发态 Firefox 登录已在试点验证。本项标记为**推迟**，不在本变更验收
      —— 回填（2026-09-27）：本条**本就是「推迟」而非「待办」**，勾选表示该决定已确认；
      「浏览器管理」变更至今未立项
- [x] 4.4 按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E 对照全绿：单测 631、E2E 43（基线 41 + 新增 2 反检测），UI 打包构建通过（Playwright 已进主进程 bundle）
- [x] 4.5 运行 `openspec validate migrate-login-launcher-to-playwright --type change --strict` 通过

## 5. 收尾（并入本变更）

- [x] 5.1 `browser-automation` 移除 pilot「试点」requirement、收敛为正式（specs delta 已含 REMOVED + ADDED，随本变更归档生效）
- [x] 5.2 归档后更新相关记录
      —— 回填：已归档
