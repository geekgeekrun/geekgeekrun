## Context

自动开聊核心 `packages/geek-auto-start-chat-with-boss/index.mjs` 有 2285 行、约 100 处 Puppeteer/Page/ElementHandle 接触点；它是仓库最后一条 Puppeteer 生产路径。已有的 Playwright 资产：

- `init-browser.mjs`：Chromium 经 playwright-extra + stealth + laodeng；显式 `executablePath`；context 选项已支持 `ignoreHTTPSErrors` / viewport。
- `utils/playwright/{wait,local-storage,cookie,block-navigation}.mjs`：与 Puppeteer 版等价的页面工具。
- `browser-init-test.mjs` + `browser-launch-backoff.mjs`：首轮初始化的测试页、15 秒总时限、3 次退避与征询；已读不回提醒已接入。
- 已读不回提醒的 `bootstrap.ts`：Playwright 启动、cookie/localStorage 注入、`context.on('page')` / `waitForPage` 的现成写法。

## Goals / Non-Goals

**Goals:**
- 用现有 Playwright 基座替换自动开聊的浏览器引擎与页面操作，业务语义不变。
- 复用浏览器启动退避、初始化测试页、征询与失联收尾，不另写一套。
- 删除自动开聊对 Puppeteer、`initPuppeteer`、`utils/puppeteer/` 与 anonymize-ua 补丁的依赖。
- 每阶段都有可执行回归：单测、mock E2E、真实 BOSS 对照。

**Non-Goals:**
- 不改筛选规则、Prompt/AI 判定、开聊/标记策略、SageTime、数据库 schema。
- 不支持 Firefox/WebKit 跑自动开聊；自动开聊固定 Chromium。
- 不替换 `@puppeteer/browsers` 的浏览器下载/路径计算。
- 不迁移 Agent 自动开聊路径（那是 `add-agent-auto-chat-mode`）。
- 不提供运行时「Puppeteer/Playwright 双引擎」开关。

## Decisions

### D1：直接换引擎，不保留长期兼容层

沿用已读不回提醒的迁移方式：用 `initBrowser` + `utils/playwright/*` 替换 Puppeteer，而不是做一个长期存在的 Puppeteer 兼容 shim。shim 会把两套语义（`waitForResponse`、`waitForNavigation`、cookie 作用域、进程句柄）永久混在核心代码里，正是本次要消除的东西。

实现时在分支上保留旧实现直到 mock E2E 与真实 BOSS 对照通过，再在同一变更里删除；回滚靠 git，不靠运行时开关。

### D2：显式 executablePath，浏览器下载器不动

`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 仍用 `getLastUsedAndAvailableBrowser()` 解析浏览器路径，但改为把 `executablePath` 显式传给 Playwright 基座；删除 `process.env.PUPPETEER_EXECUTABLE_PATH`。`@puppeteer/browsers` 继续负责下载/路径计算；`find-chrome-bin` 补丁保留。这样浏览器供给链路不变，只换消费方式。

### D3：复用启动退避与初始化测试页

自动开聊每轮启动浏览器 SHALL 走 `launchWithBackoff` + `launchBrowserWithInitTest`，与已读不回一致：首轮初始化失败 5s→10s 退避、3 次耗尽后 `confirmBrowserLaunchRetry`；初始化通过后浏览器重启失败不再退避/征询。`setBrowserLaunchExhaustedHandler` 仍由 worker 注入，避免把 messageBox 调用塞进核心包。

### D4：页面操作按 Playwright 语义重写

- 导航：`waitForURL` / `waitForLoadState` 替代 `waitForNavigation`，避免重定向 supersede 的 `NS_BINDING_ABORTED`。
- 响应等待：`page.waitForResponse((response) => response.url()...)` 的 promise 必须在点击前创建，保持「先挂等待再触发」；超时语义不变。
- 点击/输入：`page.locator(...).click()` / `fill()` / `press()`；不使用页面内 `element.click()` / `dispatchEvent`。
- cookie/localStorage：`context.addCookies(toPlaywrightCookieList(...))`、`utils/playwright/local-storage.mjs`；不再用 `page.setCookie`。
- 生命周期：关闭 `context`/`browser`；不取 `browser.process()`；`disconnect` 收尾关闭浏览器。
- 截图/页面枚举：`context.pages()` / `context.on('page')`。

### D5：`__vue__` 读取只传 JSON 可序列化子集

自动开聊里有大量 `page.evaluate(() => document.querySelector(...).__vue__...)`。迁移时沿用已读不回提醒的做法：页面函数返回显式字段的普通对象/数组，丢弃 Vue 实例、响应式内部字段与函数；取不到返回 `null`/空数组。这样 Playwright 的 JSON 序列化边界可控，也避免把大对象带出页面。

### D6：反检测固定 Chromium 三层

自动开聊走 `initBrowser({ browserType: 'chromium' })`：playwright-extra + stealth + laodeng + 原生 `userAgent`。不引入 Firefox/WebKit；不装配 anonymize-ua。反检测自检与已读不回共用同一套常驻用例。

### D7：验收以「业务结果等价」为准

迁移不是重构业务。验收对照的是：同一配置、同一批职位下，筛选通过/不通过、开聊、标记、落库条数、退出原因与重试次数。单测覆盖新页面工具；mock E2E 覆盖开聊/标记主链路；真实 BOSS 跑迁移前后两轮，按记录逐条归因差异。

## Risks / Trade-offs

- **[等待/点击语义漂移]** → 先做页面工具等价层与单测，再用 mock E2E 跑主链路；每个等待点保留原有超时与日志。
- **[`__vue__` 字段变化或序列化失败]** → 显式白名单读取；缺字段按原有「找不到候选」路径处理，不让序列化异常中断整轮。
- **[启动退避与初始化测试页行为不同]** → 复用已读不回已验证的 `launchWithBackoff` / `launchBrowserWithInitTest`，不在核心另写。
- **[进程清理/SIGKILL 收尾回归]** → 用 context/browser close + disconnect 处理器；复跑 run-stop-lifecycle 与真实强杀场景。
- **[真实 BOSS 回归成本高]** → 先固定迁移前单测/E2E 与一轮真实运行基线；迁移后同配置再跑一轮，差异逐条归因。
- **[删除 Puppeteer 后才发现遗漏消费方]** → 删除前全仓 grep + 构建 + mock 验证脚本；保留 `@puppeteer/browsers` 与 stealth 插件，避免误删浏览器供给。

## Migration Plan

1. **基线**：记录当前单测/E2E 结果、一轮真实 BOSS 的职位/开聊/标记/落库计数与退出原因。
2. **基座接线**：worker 改用 `initBrowser` + 显式 executablePath + `launchWithBackoff`；核心仍保留旧 Puppeteer 实现作为对照。
3. **页面操作分层迁移**：导航/等待 → cookie/localStorage → 列表/详情读取 → 点击/输入 → 开聊/标记 → 截图/关闭；每层跑单测与 mock E2E。
4. **真实 BOSS 对照**：同配置跑一轮，比较业务结果与落库；红点逐条归因。
5. **删除旧实现**：移除 `initPuppeteer`、`utils/puppeteer/`、`puppeteer`/anonymize-ua 依赖与补丁；更新 mock 验证脚本与 specs。
6. **收尾**：`pnpm test:unit`、`test:coverage`、`build:unpack`、`test:e2e`、真实 BOSS 多轮与 `openspec validate --strict`。

回滚：迁移在分支上进行，旧实现保留到第 4 步通过；回滚为 revert 本变更，无数据库迁移。

## Open Questions

- 自动开聊是否需要 Playwright 持久化 context 来对齐原 Puppeteer 临时 `user-data-dir` 的存储行为？实现时先用非持久化 context 跑 mock/真实对照；若 cookie/localStorage 行为有差异，再切到临时持久化 profile，并把结论写回 tasks。
