## Why

全量迁移已完成第 1 步（登录启动器）与第 2 步（站点注入 `LAUNCH_BOSS_SITE`）。剩余两条 Puppeteer 路径里，**已读不回提醒**（`READ_NO_REPLY_AUTO_REMINDER_MAIN`，1236 行）比开聊核心（`geek-auto-start-chat-with-boss`，1772 行且与 sqlite-plugin 的 tapable hook 深度耦合）小且独立，作为第 3 步风险更低。

选它还有两个结构性理由：

1. **它是 `utils/puppeteer/*` 的最后一个非核心消费方**。迁完后 `wait.mjs` 归零可删，`local-storage.mjs` 只剩开聊核心一个消费方——为最后一步扫清障碍。
2. **它会把 Playwright 侧的页面工具全部验证一遍**。`waitForPage`（context 版）迄今没有任何生产消费方，`setDomainLocalStorage`（context 版）只在站点注入路径用过；本变更让两者都真正跑在长时运行的 worker 里。

与前两步不同的是，这条路径是**长时运行的守护 worker**（无限重试外循环、每轮重启浏览器），进程生命周期管理比前两条更吃紧——而 `browser.process().kill('SIGKILL')` 恰恰是 Playwright 没有对应 API 的那类调用，本变更必须给出等价的轮次间清理方案。

## What Changes

- **`bootstrap.ts` 换引擎**：`initPuppeteer()` + `puppeteer.launch({ headless:false, ignoreHTTPSErrors, defaultViewport, devtools })` → `initBrowser({ browserType:'chromium', executablePath, contextOptions })`。反检测装配（stealth + laodeng）由基座统一提供。
- **启动选项归位**：Playwright 把 `ignoreHTTPSErrors` 与 `viewport` 放在 **context** 而非 launch，经 `initBrowser` 已有的 `contextOptions` 透传；`devtools: NODE_ENV==='development'` 在 Playwright 无对应选项（已核对 types），改用 `--auto-open-devtools-for-tabs` 启动参数。视口 `1440×800` 保持不变（spec 有约束）。
- **浏览器供给统一**：`process.env.PUPPETEER_EXECUTABLE_PATH = ...`（index.ts:762）→ 显式 `executablePath` 传入基座，与前两步一致。
- **Cookie 双向改造**：注入侧 `page.setCookie(...)` 逐条 + `sameSite` 改写 `'unspecified'` → `context.addCookies(toPlaywrightCookieList(...))`（第 2 步已建好的转换）；**采集侧** `page.cookies()`（index.ts:836 `storeStorage`）→ Playwright 的 Page **没有** `cookies()`，改 `context.cookies()` 并经 `toAppCookieList()` 补 `session` 字段，保持 `boss-cookies.json` 落盘契约不变。
- **localStorage 注入换实现**：`setDomainLocalStorage(browser, ...)` → 已有的 context 版。
- **页面等待改造**：`waitForPage(browser, ...)` → context 版；`page.waitForNavigation()` → `waitForURL`/`waitForLoadState`（与登录路径同一课）。
- **轮次间清理重写**：`browser.process().kill('SIGKILL')`（mainLoop 每轮开头）与 `page.once('close') → browser.process().kill()`（bootstrap）→ Playwright 不暴露浏览器子进程句柄，改为 `context.close()`/`browser.close()`；**`ERR_INTERNET_DISCONNECTED` 等退出码映射与 `sendToDaemon` 上报时序保持不变**。
- **`boss-operation.ts` 类型与交互**：`import { Page } from 'puppeteer'` → Playwright `Page`；`elementHandle.click()`/`type(text,{delay})`/`page.click(selector)` 在 Playwright 均存在（已核对 types），语义逐点复核而非假定等价。
- **不动**：`puppeteer-executable-check` 这个前置步骤 id 保持原样——它是与渲染层 `prerequisite-step-by-step-check.ts` 的契约标识，不是对引擎的断言；改名会波及 UI 与 spec，收益为零。
- **不动（留最后一步）**：开聊核心（`initPuppeteer`/`mainLoop`）、`DOWNLOAD_DEPENDENCIES` 的 `@puppeteer/browsers`（浏览器下载器，Playwright 无等价 JS API）；**不移除**全仓 `puppeteer`/`puppeteer-extra` 依赖与 `patches/`（收尾变更再做）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `read-no-reply-reminder`: **修改**「前置关卡校验与退出码映射」requirement（MODIFIED）——`bootstrap()` 的引擎由 Puppeteer 改为 Playwright 基座、浏览器供给改为显式 `executablePath`、cookie 注入的 `sameSite` 处理由「改写为 `'unspecified'`」改为「剥离非 `Strict|Lax|None` 值」。关卡顺序、`sendToDaemon` 上报集合、退出码映射（`LOGIN_STATUS_INVALID=82` / `ERR_INTERNET_DISCONNECTED=83` / `ACCESS_IS_DENIED=84` / `PUPPETEER_IS_NOT_EXECUTABLE=85` / `LLM_UNAVAILABLE=86`）与视口 `1440×800` 均**不变**。

> 其余 requirement（Vue 内部状态遍历、粗筛/细判、节流闸门、岗位关闭检查、复聊内容生成）描述的是业务逻辑，`page.evaluate` 等在两个引擎下同名同义，不随本变更改动。

## Impact

- **代码**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/{bootstrap,index,boss-operation}.ts`（引擎替换 + 生命周期改写 + 类型）、`packages/utils/playwright/cookie.mjs`（复用既有双向转换，预计无需改动）、`packages/utils/puppeteer/wait.mjs`（迁完归零，随本变更删除）。
- **依赖**：`packages/ui` 对 `puppeteer` 的类型引用再减两处（`Browser`/`Page`）；全仓依赖不动。
- **测试**：E2E 已有 `run-stop-lifecycle.spec.ts` 覆盖「已读不回：运行后立即停止 / 运行中停止」两条，是本变更的现成回归门；`countProcessesByExe` 断言浏览器进程起停，正好卡住本变更最大的风险点（轮次间清理）。
- **风险**：这是**长时运行 worker**，每轮重启浏览器——`browser.process().kill()` 换成 `close()` 后，若有残留进程会随轮次累积（前两步是一次性窗口，看不出这个问题）。需在真实多轮运行下观察进程数。
