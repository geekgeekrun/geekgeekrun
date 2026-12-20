## Why

试点 `pilot-playwright-migration` 已给出 **GO** 结论：Playwright 在 Chromium/Firefox 均能真实登录 BOSS 并采集可被应用消费的凭据。全量迁移的第一步选**登录启动器**——它是所有流程的前门、已在试点跑通、风险最小，适合作为后续逐包迁移的样板。本变更把试点期「与 Puppeteer 并存的实验件」转正为该包的**默认 Playwright 引擎**，并偿还试点暴露的技术债（未声明依赖、Firefox evasion 覆盖不全、反检测无常驻回归）。

## What Changes

- **前置**：补 `@geekgeekrun/geek-auto-start-chat-with-boss` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（KI-9：现为幽灵依赖，靠宿主 app 提供）。
- **反检测基座转正**：把试点的 `init-browser` / `laodeng` Playwright 变体 / `utils/playwright/*`（导航拦截、localStorage、waitForPage、cookie 补齐）规整为**正式可复用基座**（位置/命名/职责稳定）。
- **补齐 Firefox evasion（够用即止）**：Chromium 靠 `puppeteer-extra-plugin-stealth` 开箱；Firefox 走原生引擎需自研 evasion。本变更**只保障登录采集所需**（`navigator.webdriver` 已有 + 真实登录验证通过即可），其余指纹面 evasion 按实际检测信号在后续变更增量补齐。
- **反检测自检转常驻用例**：把 `anti-detection-selfcheck` 沉淀为可重复运行的跨浏览器（Chromium+Firefox）测试，作为迁移回归门。
- **登录启动器仅走 Playwright（移除该包内 Puppeteer 用法，无回退）**：`launch-bosszhipin-login-page-with-preload-extension` 的登录采集**改为仅** Playwright（`context.cookies()` + `session` 字段补齐 + localStorage），落盘格式与 `readStorageFile/writeStorageFile` 契约不变；**移除**该包对 `initPuppeteer`/Puppeteer 版 `main` 的引用（`utils.mjs`/EditThisCookie/`extract-zip` 保留——仍被未迁移的 `LAUNCH_BOSS_SITE` 使用）。**BREAKING（包内）**：该包不再提供 Puppeteer 登录路径。
- **浏览器供给：打包内仅 Chromium，复用用户已装 Chrome**：`initBrowser` 支持 `executablePath`，打包后经 `getLastUsedAndAvailableBrowser()` 把用户 Chrome 路径传入（不依赖 Playwright 自带浏览器下载）。**Firefox 打包内暂不支持**（Playwright Firefox 需其自带 juggler 构建）——留待「浏览器管理」变更，与本变更 Non-Goal 一致。
- **收尾（并入本变更）**：移除 `pilot-playwright-migration` 引入的「Playwright 试点浏览器基座」requirement，收敛为正式 requirement。**前置**：需先归档 `pilot-playwright-migration`（其试点 requirement 进入 main specs 后本变更方可移除之）。
- **不动（留后续 `migrate-*` 变更）**：开聊核心（`geek-auto-start-chat-with-boss` 的 `initPuppeteer`/`mainLoop`）、已读不回提醒、UI 其它 flow（含 `LAUNCH_BOSS_SITE` 的 UI 登录路径，仍用 Puppeteer/扩展）、DOWNLOAD_DEPENDENCIES 浏览器管理；**不移除**全仓 Puppeteer 依赖与 `patches/`（收尾变更再做）。

## Capabilities

### New Capabilities
（无）

- `browser-automation`: **移除** pilot 的「Playwright 试点浏览器基座（playwright-extra + stealth）」requirement（REMOVED），**新增**登录路径的**正式 Playwright 基座** requirement（ADDED）——按浏览器分流（Chromium=playwright-extra+stealth；Firefox=原生引擎+laodeng+自研 evasion）、并要求常驻的跨浏览器反检测自检。（依赖：pilot 先归档）
- `session-login`: **新增**「登录采集的 Playwright 默认引擎与 cookie 字段补齐」requirement（ADDED）——登录启动器仅用 Playwright 采集（`context.cookies()` 补 `session`、不依赖 EditThisCookie 扩展），保持凭据组成、落盘位置与读写契约不变。（EditThisCookie/Puppeteer 时序等 requirement 仍描述未迁移的 UI 登录路径，本变更不动）

## Impact

- **代码**：`packages/utils/playwright/*`（转正）、`packages/laodeng/playwright.mjs`、`packages/launch-bosszhipin-login-page-with-preload-extension/`（`index.mjs` 移除 Puppeteer 版 `main`/`initPuppeteer` 引用与 EditThisCookie 登录依赖，登录仅走 `login-playwright.mjs`；`init-browser`/`run-login` 保留）、`packages/geek-auto-start-chat-with-boss/package.json`（补 sqlite-plugin 依赖）。
- **依赖**：`playwright` / `playwright-extra` / `puppeteer-extra-plugin-stealth` 为该包正式 dep（试点已加）；该包**移除**对 `puppeteer-extra`/`initPuppeteer` 的引用（EditThisCookie 相关 `extract-zip`/扩展落地若仅登录用亦可清理）。全仓 Puppeteer 依赖仍保留（其它未迁移包在用）。
- **测试**：新增/转正跨浏览器反检测自检；按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E 对照，红点逐条归因。
- **风险**：Firefox evasion 对抗真实 BOSS 的长期有效性、登录导航编排在真实站点的稳定性——均需真实环境人工验收（沿用试点方式，不纳入自动化测试）。
