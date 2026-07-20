## Why

试点 `pilot-playwright-migration` 已给出 **GO** 结论：Playwright 在 Chromium/Firefox 均能真实登录 BOSS 并采集可被应用消费的凭据。全量迁移的第一步选**登录启动器**——它是所有流程的前门、已在试点跑通、风险最小，适合作为后续逐包迁移的样板。本变更把试点期「与 Puppeteer 并存的实验件」转正为该包的**默认 Playwright 引擎**，并偿还试点暴露的技术债（未声明依赖、Firefox evasion 覆盖不全、反检测无常驻回归）。

## What Changes

- **前置**：补 `@geekgeekrun/geek-auto-start-chat-with-boss` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（KI-9：现为幽灵依赖，靠宿主 app 提供）。
- **反检测基座转正**：把试点的 `init-browser` / `laodeng` Playwright 变体 / `utils/playwright/*`（导航拦截、localStorage、waitForPage、cookie 补齐）规整为**正式可复用基座**（位置/命名/职责稳定）。
- **补齐 Firefox evasion 集**：Chromium 靠 `puppeteer-extra-plugin-stealth` 开箱；Firefox 走原生引擎，需自研 evasion。试点已补 `navigator.webdriver`，本变更补齐其余 Chromium-only evasion 的 Firefox 等价（UA/navigator/WebGL 等，按检测面评估取舍）。
- **反检测自检转常驻用例**：把 `anti-detection-selfcheck` 沉淀为可重复运行的跨浏览器（Chromium+Firefox）测试，作为迁移回归门。
- **登录启动器默认走 Playwright**：`launch-bosszhipin-login-page-with-preload-extension` 的默认登录采集改用 Playwright（`context.cookies()` + `session` 字段补齐 + localStorage），落盘格式与 `readStorageFile/writeStorageFile` 契约保持不变。Puppeteer 版降级为回退或移除该包内 Puppeteer 用法。
- **不动（留后续 `migrate-*` 变更）**：开聊核心（`geek-auto-start-chat-with-boss` 的 `initPuppeteer`/`mainLoop`）、已读不回提醒、UI 其它 flow、DOWNLOAD_DEPENDENCIES 浏览器管理；**不移除**全仓 Puppeteer 依赖与 `patches/`（收尾变更再做）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`: 将 pilot 引入的「Playwright 试点浏览器基座」requirement 从「与 Puppeteer 并存的试点」**收敛**为登录路径的**正式 Playwright 基座**——按浏览器分流（Chromium=playwright-extra+stealth；Firefox=原生引擎+laodeng+自研 evasion 集）、并要求常驻的跨浏览器反检测自检。
- `session-login`: 登录凭据**采集**的默认实现改为 Playwright（`context.cookies()` 并补齐 `session` 字段以过 `checkCookieListFormat`），保持凭据的组成、落盘位置与读写契约不变。

## Impact

- **代码**：`packages/utils/playwright/*`（转正）、`packages/laodeng/playwright.mjs`、`packages/launch-bosszhipin-login-page-with-preload-extension/{init-browser,login-playwright,run-login}.mjs`、`packages/geek-auto-start-chat-with-boss/package.json`（补 sqlite-plugin 依赖）。
- **依赖**：`playwright` / `playwright-extra` / `puppeteer-extra-plugin-stealth` 为该包正式 dep（试点已加）；Puppeteer 仍保留（其它未迁移包在用）。
- **测试**：新增/转正跨浏览器反检测自检；按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E 对照，红点逐条归因。
- **风险**：Firefox evasion 对抗真实 BOSS 的长期有效性、登录导航编排在真实站点的稳定性——均需真实环境人工验收（沿用试点方式，不纳入自动化测试）。
