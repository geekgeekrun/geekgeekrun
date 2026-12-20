## Context

全量迁移前两步已归档：登录启动器（`migrate-login-launcher-to-playwright`）与站点注入（`migrate-launch-boss-site`）。沉淀出的可复用件：`init-browser.mjs`（playwright-extra + stealth + laodeng + `executablePath` + `contextOptions` + CDP 扩展预加载）、`utils/playwright/{block-navigation,local-storage,wait,cookie}.mjs`（含双向 cookie 转换 `toAppCookieList` / `toPlaywrightCookieList`）。

本变更目标 `READ_NO_REPLY_AUTO_REMINDER_MAIN`（1236 行 / 4 文件）。现状 Puppeteer 接触面（已逐一清点）：

| 文件 | 行数 | Puppeteer 接触点 |
|---|---|---|
| `bootstrap.ts` | 57 | `initPuppeteer` + `puppeteer.launch({headless,ignoreHTTPSErrors,defaultViewport,devtools})`、`browser.pages()`、`page.setCookie` 循环、`setDomainLocalStorage(browser,…)`、`page.goto` + `page.waitForNavigation`、`page.once('close') → browser.process().kill()` |
| `index.ts` | 847 | `import {Browser,Page} from 'puppeteer'`、`waitForPage(browser,…)`、`browser.process().kill('SIGKILL')`、`browser.close()`×2、`page.waitForResponse`×2、`page.waitForFunction`、`page.evaluate`×4、`page.cookies()`、`process.env.PUPPETEER_EXECUTABLE_PATH` |
| `boss-operation.ts` | 292 | `import {Page} from 'puppeteer'`、`page.$`×4、`elementHandle.click()`×4、`elementHandle.type(text,{delay})`、`page.click(selector)` |
| `types.ts` | 40 | 无 |

与前两步的关键差异：**这是长时运行的守护 worker**，无限重试外循环每轮都重启浏览器。前两条路径是一次性窗口，进程清理做得糙也看不出来；这里做糙了会随轮次累积。

参照现状：`openspec/specs/read-no-reply-reminder`、`openspec/specs/browser-automation`。

## Goals / Non-Goals

**Goals:**
- 该 flow 仅走 Playwright 基座，移除全部 Puppeteer 用法（含类型引用），行为逐条等价。
- 轮次间浏览器清理有明确、可验证的等价方案（不依赖 `browser.process()`）。
- 迁完后 `utils/puppeteer/wait.mjs` 归零可删。

**Non-Goals:**
- 不迁开聊核心（留最后一步）、不动 `DOWNLOAD_DEPENDENCIES` 的 `@puppeteer/browsers`（浏览器下载器）。
- 不移除全仓 `puppeteer`/`puppeteer-extra` 依赖与 `patches/`（收尾变更）。
- 不改 `puppeteer-executable-check` 步骤 id、不改退出码映射、不改 `sendToDaemon` 上报集合、不改业务判定逻辑（粗筛/细判/节流/LLM 回退）。

## Decisions

**决策 1：`bootstrap()` 直接用 `initBrowser`，启动选项按 Playwright 的归属重排。**
- `ignoreHTTPSErrors` 与 `viewport` 在 Playwright 属 **context** 选项（已核对 `playwright-core/types`：`launch` 上没有这两个字段），经 `initBrowser` 已有的 `contextOptions` 透传：`contextOptions: { ignoreHTTPSErrors: true, viewport: { width: 1440, height: 800 } }`。
- `devtools` 在 Playwright **没有对应 launch 选项**（types 里 `devtools` 只出现在 CDP 相关处，无 launch 字段）。开发态开 DevTools 改用 `launchOptions.args: ['--auto-open-devtools-for-tabs']`，保持 `NODE_ENV === 'development'` 的条件不变。
- 本 flow **不需要扩展**（EditThisCookie 只服务登录/站点注入），故走 `initBrowser` 的非持久化分支（`launch` + `newContext`），比站点注入路径更简单。

**决策 2：轮次间清理——`close()` + 显式置空，失败必须吞掉。**
- Puppeteer 侧两处硬杀进程：`mainLoop` 每轮开头 `browser.process().kill('SIGKILL')`，以及 `bootstrap` 里 `page.once('close') → browser.process().kill()`。Playwright 无此句柄。
- 改为 `await context.close()` / `await browser.close()`，包 try/catch 后 `browser = null`——**关闭失败绝不能中断重试外循环**（现状 `kill()` 外面就是 try/catch/finally，语义一致）。
- 页面关闭即收尾那处，改用 `page.once('close')` → 关闭 context/browser（与站点注入路径同一套写法）。
- **风险点与验收挂钩**：E2E 的 `run-stop-lifecycle.spec.ts` 已有「已读不回：运行后立即停止 / 运行中停止 → 浏览器退出且不自动重启」两条，且其 `countProcessesByExe` 在上一变更里刚被修好（此前在 macOS 上恒返回 0，断言形同虚设）。这两条正好卡住本决策。

**决策 3：cookie 双向都走既有转换，不新造轮子。**
- 注入：`context.addCookies(toPlaywrightCookieList(bossCookies))`——`sameSite: 'unspecified'` 会让 Playwright **整批**抛 `expected one of (Strict|Lax|None)`，这在第 2 步已实测确认。
- 采集：Playwright 的 Page 没有 `cookies()`，改 `context.cookies()` + `toAppCookieList()` 补 `session`。
- **语义差异需留意**：Puppeteer 的 `page.cookies()` 默认只返回当前页 URL 可见的 cookie，`context.cookies()` 返回上下文全部。本 flow 的 context 只用于 zhipin，且 `storeStorage` 的产物要供其它路径消费（越全越好），故取全量；如实测发现混入无关域，再收窄为 `context.cookies('https://www.zhipin.com')`。

**决策 4：`page.evaluate` / 元素交互不重写，逐点实测。**
- `page.$`、`elementHandle.click()`、`elementHandle.type(text,{delay})`、`page.click(selector)`、`page.waitForResponse`、`page.evaluate` 在 Playwright 均存在（已核对 types；`type`/`click(selector)` 虽标注 deprecated 但可用）。
- `page.waitForFunction` **签名不同**：Puppeteer 是 `(fn, options, ...args)`，Playwright 是 `(fn, arg, options)`——第 2 步就是在这里踩过坑，本次先审再改。
- `page.waitForNavigation()` 按前两步的结论替换为 `waitForURL` / `waitForLoadState`（它在重定向链被 supersede 时会抛 `NS_BINDING_ABORTED`）。
- 决策：**不重写取值方式**，避免把引擎迁移与业务改写混在一起；确有差异的就地收窄。

**决策 5：`waitForPage` 换 context 版，顺带成为它的首个生产消费方。**
- `utils/playwright/wait.mjs` 迄今只有实现没有消费方（context 轮询 + `context.on('page')` 事件双驱动）。本变更把 `waitForPage(browser, …)` 换成 `waitForPage(context, …)`，让它真正跑起来。
- 迁完后 `utils/puppeteer/wait.mjs` 消费方归零 → 随本变更删除（连同单测），与第 2 步删 `block-navigation` 同一处理。

## Risks / Trade-offs

- [轮次间进程累积] 长时 worker 每轮重启浏览器，`close()` 若未彻底回收会随轮次累积——前两步看不出这个问题 → 由 `run-stop-lifecycle` 两条 E2E + 真实多轮运行时观察进程数把关。
- [`waitForPage` 首次生产使用] 该实现从未在真实场景跑过，轮询 + 事件双驱动的收敛行为未经验证 → 用例覆盖 + 真实运行观察；必要时补单测。
- [`context.cookies()` 取全量] 与 `page.cookies()` 的可见性语义不同，可能写入更多 cookie → 实测比对落盘内容，异常则收窄到 zhipin 域。
- [长会话反检测] 该 worker 会连续运行数小时，暴露面比前两条路径大 → 沿用基座的 stealth + laodeng，真实运行验收。

## Migration Plan

1. `bootstrap.ts` 换引擎：`initBrowser` + `executablePath` + `contextOptions`（viewport/ignoreHTTPSErrors）+ 开发态 devtools 参数；cookie/localStorage 注入换实现；`waitForNavigation` 改写。
2. `index.ts`：类型换 Playwright；`waitForPage` 换 context 版；`storeStorage` 改 `context.cookies()` + `toAppCookieList`；浏览器供给改显式 `executablePath`。
3. `index.ts` 生命周期：两处 `browser.process().kill()` → `close()`，保持 try/catch 吞错语义与退出码映射。
4. `boss-operation.ts`：类型换 Playwright，逐点复核 `$`/`click`/`type` 语义。
5. 逐点实测 `page.evaluate`（`__vue__` 取值）与 `waitForFunction` 签名。
6. 验收：E2E `run-stop-lifecycle` 已读不回两条 + 全量 43 条；真实多轮运行观察进程数与反检测。
7. 收尾：删 `utils/puppeteer/wait.mjs`（含单测）；核对 `packages/ui` 剩余 Puppeteer 引用只剩开聊核心 + `@puppeteer/browsers`。

## Open Questions

- `context.cookies()` 取全量是否会让 `boss-cookies.json` 混入非 zhipin 域 cookie？apply 时比对落盘内容确认。
- 长时运行下 Playwright 的 context 是否需要周期性重建（内存/句柄）？现状每轮重启浏览器，天然覆盖，暂不额外处理。
- 开聊核心迁移后 `utils/puppeteer/local-storage.mjs` 才能删——留最后一步。
