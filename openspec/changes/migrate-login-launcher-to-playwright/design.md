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

**决策 1：与 pilot 规范的衔接采用「新增正式 requirement + 收尾再移除试点 requirement」。**
- 本变更 spec 用 **ADDED**（不依赖 pilot 归档次序即可校验通过）。
- pilot 的「Playwright 试点浏览器基座」requirement 在 pilot 归档后进入 main，与本变更「Playwright 浏览器基座（登录路径正式引擎）」暂时并存；由**收尾变更**统一移除试点 requirement、收敛 specs。
- **建议实施次序**：先 `/opsx:archive pilot-playwright-migration`，再 apply 本变更；这样 main specs 已含试点基座，实现时直接演进。

**决策 2：Firefox 走原生引擎 + 自研 evasion（承接试点结论）。**
- stealth 为 Chromium 导向：注入的 Chromium 启动参数会被 Firefox 当 URL 打开（多窗口）、`user-agent-override` 依赖 CDP 报错。Firefox 故用 `playwright.firefox` + laodeng + 自研 evasion（试点已补 `navigator.webdriver`；本变更评估补齐 UA/navigator/WebGL 等检测面）。

**决策 3：默认引擎切换保持可回退。**
- 登录启动器默认 Playwright；保留 Puppeteer 路径为可选回退（或移除该包内 Puppeteer 用法，视回退是否仍需要而定，apply 时确认）。

**决策 4：文件落点尽量沿用试点位置，减少改动面。**
- `utils/playwright/*` 已是通用位置；`init-browser`/`login-playwright` 留在登录启动器包；仅做命名/职责稳定化与必要的正式化（去掉「试点」措辞、补文档与测试）。

## Risks / Trade-offs

- [Firefox 自研 evasion 覆盖度对抗真实 BOSS 的长期有效性] → 以反检测自检 + 真实登录人工验收把关；覆盖面按检测信号增量补齐，不追求一次到位。
- [登录导航编排在真实站点的稳定性（重定向/安全校验）] → 已改用 `waitForURL`/`waitForLoadState`；真实环境回归由人工验收。
- [默认引擎切换影响调用方（UI/CLI）] → 行为等价（同样落盘 `boss-cookies.json`/`boss-local-storage.json`）；按 baseline 复跑 E2E 对照。

## Migration Plan

1. 前置：补 sqlite-plugin 依赖声明，确认登录启动器可独立解析运行。
2. 基座正式化 + Firefox evasion 补齐 + 反检测自检转常驻用例（可自动化，先做）。
3. 登录启动器默认切 Playwright；Puppeteer 路径按决策 3 处理。
4. 验收：反检测自检双浏览器 PASS（自动化）；真实 Chromium/Firefox 登录采集 + 凭据消费（人工，沿用试点方式）。
5. 回归：按 `pilot-playwright-migration/baseline.md` 复跑单测 + E2E，红点逐条归因。
6. 收尾（本变更或另起）：更新 `browser-automation`/`session-login` specs，移除 pilot 试点 requirement。

## Open Questions

- Firefox 需要哪些额外 evasion 才「够用」？以真实 BOSS 反馈为准增量补。
- 是否保留 Puppeteer 登录路径作为回退，还是本步即移除该包内 Puppeteer 用法？apply 时依回退需求确认。
- 是否需要 WebKit？当前 Non-Goal。
