## Why

自动开聊核心是仓库里最后一条仍依赖 Puppeteer 的生产流程：`packages/geek-auto-start-chat-with-boss/index.mjs` 有 2285 行、约 100 处 Puppeteer/Page/ElementHandle 接触点，UI worker 仍通过 `PUPPETEER_EXECUTABLE_PATH` 与 `initPuppeteer()` 装配它。登录、站点注入、已读不回提醒都已迁到 Playwright 基座，`initBrowser`、`utils/playwright/*`、浏览器启动退避与初始化测试页已被后两条流程验证；继续保留两套引擎，会让两份浏览器生命周期、反检测装配和页面工具长期并存，也使 `puppeteer`、anonymize-ua 补丁与 `utils/puppeteer/` 无法移除。

这次迁移要把自动开聊核心也收敛到 Playwright，**不改变任何筛选、开聊、标记与重试的业务语义**，只替换浏览器引擎与页面操作实现。

## What Changes

- 自动开聊核心从 `initPuppeteer()` + `puppeteer.launch` 迁到 `initBrowser()`（Playwright Chromium）+ 显式 `executablePath`；不再依赖 `PUPPETEER_EXECUTABLE_PATH`。
- 复用已测的浏览器启动退避、初始化测试页与征询：`launchWithBackoff` / `launchBrowserWithInitTest` / `confirmBrowserLaunchRetry`。
- 逐段把页面操作迁到 Playwright 语义：导航与等待、`waitForResponse`、`page.$`/`ElementHandle` 点击与输入、`__vue__` 取值、cookie/localStorage 注入、截图、关闭与进程失联收尾。
- `__vue__` 取值改为 JSON 可序列化白名单字段，避免把 Vue 实例/响应式对象带过 `page.evaluate` 边界。
- 自动开聊 worker 的浏览器供给、清理与 `closeBrowserWindow` 统一走 Playwright context/browser，不再取 `browser.process()`。
- mock 开聊验证脚本从 `initPuppeteer()` 改为 Playwright 基座；E2E 继续覆盖 mock 站点主链路，真实 BOSS 新增迁移前后对照。
- 清理：删除 `initPuppeteer`、`utils/puppeteer/local-storage.mjs`、自动开聊的 `puppeteer` 依赖、anonymize-ua 依赖与对应 patch；保留 `@puppeteer/browsers`（浏览器下载/路径计算）、`playwright-extra`、stealth 与 laodeng 的 Playwright 适配器。
- **BREAKING（仅内部）**：移除 `initPuppeteer` 导出与 `PUPPETEER_EXECUTABLE_PATH` 约定；仓库内 mock 验证脚本同步改造，不保留运行时双引擎开关。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `auto-chat-core`: 新增「自动开聊核心运行在 Playwright Chromium 基座」的引擎约束；业务判定、开聊/标记/重试语义不变。
- `browser-automation`: Playwright 基座从「登录/站点注入/提醒」扩展到自动开聊；移除 Puppeteer 专用装配 `initPuppeteer` 与 `utils/puppeteer/` 页面工具；反检测收敛为 Playwright 的 stealth + laodeng + 原生 UA；anonymize-ua 补丁退役。
- `process-management`: worker 进程描述从「承载 Puppeteer 自动化」改为「承载 Playwright 浏览器自动化」，生命周期与归属不变。

## Impact

- **核心**：`packages/geek-auto-start-chat-with-boss/index.mjs`（引擎、页面操作、等待、清理），以及同包的 `package.json` 依赖。
- **UI worker**：`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts` 的浏览器供给、初始化、退避征询与失联收尾。
- **基座**：复用 `packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs`、`packages/utils/playwright/{wait,local-storage,cookie,block-navigation}.mjs`、`packages/utils/browser-init-test.mjs`、`browser-launch-backoff.mjs`。
- **工具/脚本**：`packages/mock-boss-site/scripts/verify-automation-entry.mjs`、`verify-ai-cache-page-ops.mjs` 与 mock E2E。
- **依赖/补丁**：移除 auto-chat 的 `puppeteer`、`puppeteer-extra` 使用（`puppeteer-extra-plugin-stealth` 仍经 `playwright-extra` 使用）、`puppeteer-extra-plugin-anonymize-ua` 与对应 `patches/` 补丁；保留 `@puppeteer/browsers` 与 `find-chrome-bin`。
- **测试/验收**：单测、mock 开聊 E2E、`build:unpack`、真实 BOSS 多轮对照；每阶段按现有测试基线归因红点。
- **不涉及**：筛选规则、Prompt/AI 判定、配置字段、数据库 schema、UI 布局、Firefox/WebKit、Agent 自动开聊路径。
