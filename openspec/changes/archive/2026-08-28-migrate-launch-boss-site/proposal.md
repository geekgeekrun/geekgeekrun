## Why

`migrate-login-launcher-to-playwright` 已把**登录启动器**切成 Playwright（第 1 步）。全量迁移的第 2 步选 `LAUNCH_BOSS_SITE`（`--mode=launchBossSite`，「打开 BOSS 站点」的凭据注入 + 手动浏览记录），理由是它在三处剩余 Puppeteer 调用点里**规模最小、API 最浅**（439 行，`page.evaluate`×9、`page.url`×5，无 `mouse`/`evaluateHandle`/复杂等待编排），适合在动 1772 行的开聊核心之前，先把两处**跨路径共用的机制**在真实环境里验证完：

1. **扩展预加载**：它是全仓最后一个依赖 Puppeteer `enableExtensions` 的地方。该能力已在 `init-browser.mjs` 用 CDP `Extensions.loadUnpacked` 实现（品牌版 Google Chrome 137+ 已硬禁 `--load-extension`，CDP 是官方替代通道），但迄今只在登录路径用过；本变更让站点注入路径也复用它，并把该机制**写进 spec**（目前无任何 requirement 描述它，属未记录的既有实现）。
2. **浏览器供给**：它目前靠父进程注入 `PUPPETEER_EXECUTABLE_PATH` 环境变量拿用户已装 Chrome —— Playwright **不认**该环境变量。本变更把浏览器供给统一到与登录路径一致的显式 `executablePath`。

同时偿还两处此前迁移未覆盖的技术债：`utils/puppeteer/*`（`block-navigation`/`local-storage`/`wait`）在本变更后**再无 Puppeteer 消费方**（开聊核心与已读不回用的是核心内联逻辑），可随之判定去留；`browser.process().kill()` 这一 Playwright 无对应 API 的进程收尾方式需改写为上下文级关闭。

## What Changes

- **站点注入改走 Playwright 基座**：`LAUNCH_BOSS_SITE` 用 `initBrowser({ browserType:'chromium', executablePath, enableExtensions:[editThisCookieExtensionPath] })` 取代 `initPuppeteer()` + `puppeteer.launch({ headless:false, pipe:true, enableExtensions })`。反检测装配（stealth + laodeng）由基座统一提供。
- **浏览器供给统一**：flow 内经 `getLastUsedAndAvailableBrowser()` 取 `executablePath` 传入基座（与登录 flow 一致）；父进程 `--mode=launchBossSite` 的 spawn **不再依赖** `PUPPETEER_EXECUTABLE_PATH` 传递浏览器路径。
- **Cookie 注入改写**：`page.setCookie(...)` 逐条 + `sameSite` 一律改写为 `'unspecified'` → `context.addCookies(...)` 批量。Playwright 的 `sameSite` 仅接受 `Strict|Lax|None`，`'unspecified'` **非法**，故新增 `toPlaywrightCookieList()`（`packages/utils/playwright/cookie.mjs`，与既有 `toAppCookieList()` 互为反向）：剥离非法 `sameSite`、补齐 `domain`+`path`、把 `session` 语义映射回 `expires`。
- **localStorage 注入换实现**：`setDomainLocalStorage(browser, ...)`（puppeteer 版）→ 已有的 `packages/utils/playwright/local-storage.mjs`（context 版，`page.route` 假响应）。
- **页面/进程编排改写**：`browser.on('targetcreated')` → `context.on('page')`（含启动时已存在的页面）；`browser.newPage()`/`browser.pages()` → `context.*`；`browser.process().kill()` → `context.close()`/`browser.close()`，`SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 由父进程 `process.kill` 收尾的既有 pipe 协议**不变**。
- **扩展预加载机制入 spec**：新增 requirement 描述「Chromium 扩展预加载经 CDP `Extensions.loadUnpacked`」——含前置条件（须经 `--remote-debugging-pipe` 连接、启动参数不得留 `--disable-extensions`、需 `--enable-unsafe-extension-debugging`）与「不得改用 `--load-extension`」的约束。
- **行为等价要求**：手动浏览期间落库的四类记录（岗位快照/招聘状态、标记不合适、手动开聊、聊天消息）与 `NEW_WINDOW` 开新窗口、最后一页关闭即收尾等对外行为**逐条保持不变**。
- **不动（留后续 `migrate-*` 变更）**：开聊核心（`geek-auto-start-chat-with-boss` 的 `initPuppeteer`/`mainLoop`）、已读不回提醒、`DOWNLOAD_DEPENDENCIES` 浏览器管理（`@puppeteer/browsers` 作为**下载器**保留，非自动化引擎）；**不移除**全仓 `puppeteer`/`puppeteer-extra` 依赖与 `patches/`（收尾变更再做）。`puppeteer-extra-plugin-stealth` 为 Playwright 反检测实现本体，**长期保留**。

## Capabilities

### New Capabilities
（无）

- `session-login`: **修改**「凭据消费——向真实浏览器注入」requirement（MODIFIED）——注入引擎由 Puppeteer 改为 Playwright 基座（`context.addCookies` + context 版 `setDomainLocalStorage`），`sameSite` 处理规则随之变更（剥离而非改写为 `'unspecified'`），凭据来源、落盘契约与子进程 pipe 协议不变。
- `browser-automation`: **新增**「Chromium 扩展预加载（CDP `Extensions.loadUnpacked`）」requirement（ADDED）——记录当前实现与其硬前置，并明确禁止回退到 `--load-extension`；**新增**「站点注入路径的 Playwright 基座与浏览器供给」requirement（ADDED）——持久化上下文形态、`executablePath` 显式供给、页面/进程生命周期编排。（硬前置：需 `migrate-login-launcher-to-playwright` 先归档，其「Playwright 浏览器基座（登录路径正式引擎）」requirement 进入 main specs 后本变更方能引用之）

## Impact

- **代码**：`packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts`（引擎替换 + 编排改写）、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`（spawn 不再靠 `PUPPETEER_EXECUTABLE_PATH` 供给浏览器）、`packages/utils/playwright/cookie.mjs`（新增 `toPlaywrightCookieList`）、`packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs`（如需支持"注入前不导航"等站点注入所需的小口子）、`packages/utils/puppeteer/*`（迁移后无消费方，判定去留）。
- **依赖**：`packages/ui` 移除对 `puppeteer`（类型 `Target`）的引用；`puppeteer`/`puppeteer-extra` 仍被开聊核心与已读不回使用，全仓不动。
- **测试**：`toPlaywrightCookieList` 补单测（纯函数，含 `sameSite` 剥离、`session`↔`expires`、`domain`/`path` 兜底）；反检测自检沿用现有跨浏览器用例；E2E 按基线复跑。
- **风险**：站点注入是**用户长时间手动浏览**的窗口（不同于登录的短会话），Playwright + stealth 在长会话下的反检测有效性、以及 `page.evaluate('...__vue__...')` 取 Vue 实例数据在 Playwright 序列化约束下的行为差异，均需真实环境人工验收。
