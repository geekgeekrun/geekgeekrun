## Context

`pilot-playwright-migration` 已给出 **GO**：Chromium/Firefox 均真实登录 BOSS 成功、凭据可被应用消费、反检测自检双 PASS。试点已产出可复用件：`utils/playwright/{block-navigation,local-storage,wait,cookie}.mjs`、`laodeng/playwright.mjs`、`launch-bosszhipin-.../{init-browser,login-playwright,run-login}.mjs`、`anti-detection-selfcheck.mjs`。本变更是全量迁移的第一步：把这些从「试点/并存」转正为**登录启动器的默认 Playwright 引擎**，并偿还试点技术债。

- 依据：`changes/pilot-playwright-migration` 的 go/no-go 结论与 backlog。
- 参照现状：`openspec/specs/browser-automation`、`session-login`。

## Goals / Non-Goals

**Goals:**
- 补 `geek-auto-start-chat-with-boss` 对 `@geekgeekrun/sqlite-plugin` 的依赖声明（KI-9）。
- 把 Playwright 基座与页面工具转正为稳定可复用件；补齐 Firefox 自研 evasion 集；反检测自检转常驻用例（Chromium+Firefox）。
- 登录启动器默认走 Playwright（`context.cookies()` + `session` 补齐 + localStorage），保持落盘/读写契约不变。

**Non-Goals:**
- 不迁移开聊核心（`initPuppeteer`/`mainLoop`）、已读不回、UI 其它 flow、DOWNLOAD_DEPENDENCIES 浏览器管理（后续 `migrate-*`）。
- 不移除全仓 Puppeteer 依赖与 `patches/`（收尾变更）。

## Decisions

**决策 1：收尾并入本变更（移除 pilot 试点 requirement），并以「先归档 pilot」为硬前置。**
- 本变更 spec 对 `browser-automation` 用 **REMOVED（试点 requirement）+ ADDED（正式 requirement）**，一步收敛，不留重复。
- **硬前置**：必须先 `/opsx:archive pilot-playwright-migration`（其试点 requirement 进入 main specs 后，本变更方能 REMOVED 之）。这是 apply 前置，非可选。

**决策 2：Firefox 走原生引擎 + 自研 evasion，且「够用即止」。**
- stealth 为 Chromium 导向：注入的 Chromium 启动参数会被 Firefox 当 URL 打开（多窗口）、`user-agent-override` 依赖 CDP 报错。Firefox 故用 `playwright.firefox` + laodeng + 自研 evasion。
- **范围收敛**：本变更只保障**登录采集所需**（`navigator.webdriver` 已有 + 真实登录验证通过即可）；UA/navigator/WebGL 等其余指纹面 evasion 按实际检测信号在后续变更增量补齐，不在本步追求完整。

**决策 3：登录启动器仅走 Playwright，移除该包内 Puppeteer 用法（无回退）。**
- `launch-bosszhipin-...` 的 `index.mjs` 移除 Puppeteer 版 `main`，改为 re-export `login-playwright` 的 `mainWithPlaywright`/`loginEventBus`；UI 调用方去掉 `initPuppeteer`、改用 `mainWithPlaywright`。
- `utils.mjs`/EditThisCookie/`extract-zip` **保留**——实测仍被未迁移的 `LAUNCH_BOSS_SITE` import，非该包登录所需，故不清理。
- 该包内为 **BREAKING**：不再提供 Puppeteer 登录路径。行为等价（同样落盘 `boss-cookies.json`/`boss-local-storage.json`）。
- 注意：`session-login` 中 EditThisCookie/Puppeteer 时序等 requirement 仍适用于**未迁移的 UI 登录路径**（`LAUNCH_BOSS_SITE`），本变更不动。

**决策 4（apply 期新增）：浏览器供给——打包内仅 Chromium，经 `executablePath` 复用用户 Chrome。**
- 背景：Playwright 默认用自带浏览器（打包产物未装）；而现有 Puppeteer 流程复用用户已装 Chrome（`getLastUsedAndAvailableBrowser()`）。
- 决策：`initBrowser` 增加 `executablePath`（仅 Chromium 生效），UI 调用方把用户 Chrome 路径传入 → 打包后无需下载浏览器即可跑 Playwright。
- **Firefox 打包内暂不支持**：Playwright Firefox 需其自带 juggler 构建，无法用系统 Firefox；留待「浏览器管理」变更（与 Non-Goal 一致）。开发态 Firefox（`npx playwright install`）不受影响。
- **待真实验收（4.2）**：Playwright 库 + `executablePath` 拉起，在**打包 Electron 子进程**（asar）内能否跑通，是本决策的关键风险点，需打包后人工真实登录验证。

**决策 4：文件落点尽量沿用试点位置，减少改动面。**
- `utils/playwright/*` 已是通用位置；`init-browser`/`login-playwright` 留在登录启动器包；仅做命名/职责稳定化与必要的正式化（去掉「试点」措辞、补文档与测试）。

## Risks / Trade-offs

- [Firefox 自研 evasion 覆盖度对抗真实 BOSS 的长期有效性] → 以反检测自检 + 真实登录人工验收把关；覆盖面按检测信号增量补齐，不追求一次到位。
- [登录导航编排在真实站点的稳定性（重定向/安全校验）] → 已改用 `waitForURL`/`waitForLoadState`；真实环境回归由人工验收。
- [默认引擎切换影响调用方（UI/CLI）] → 行为等价（同样落盘 `boss-cookies.json`/`boss-local-storage.json`）；按 baseline 复跑 E2E 对照。

## Migration Plan

0. **硬前置**：`/opsx:archive pilot-playwright-migration`（试点 requirement 并入 main specs）。
1. 前置：补 sqlite-plugin 依赖声明，确认登录启动器可独立解析运行。
2. 基座正式化 + Firefox evasion（够用即止）+ 反检测自检转常驻用例（可自动化，先做）。
3. 登录启动器仅切 Playwright，移除该包内 Puppeteer 用法（无回退）；调用方改用 Playwright 入口。
4. 验收：反检测自检双浏览器 PASS（自动化）；真实 Chromium/Firefox 登录采集 + 凭据消费（人工，沿用试点方式）。
5. 回归：按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E，红点逐条归因。
6. 收尾（并入本变更）：`browser-automation` 移除 pilot 试点 requirement、收敛为正式（见 specs delta）。

## Open Questions

- Firefox「够用」的最小 evasion 集以真实 BOSS 反馈为准；后续变更据检测信号增量补。
- 该包 EditThisCookie 相关代码（`extract-zip`/扩展落地）除登录外是否另有用途？apply 时确认后清理。
- 是否需要 WebKit？当前 Non-Goal。
