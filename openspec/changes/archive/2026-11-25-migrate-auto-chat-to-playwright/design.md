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

## Implementation Notes（2026-11-22）

- **基座搬家**：`init-browser.mjs` 从登录包移到 `packages/utils/playwright/`，避免
  `geek-auto-start-chat-with-boss` 反向依赖登录包形成包环；登录、站点注入、提醒、
  自动开聊统一从 utils 引用。
- **核心接口**：`mainLoop(hooks, { executablePath })` 显式接收浏览器路径；worker
  从 `getLastUsedAndAvailableBrowser()` 解析后传入，mock 脚本可用
  `CHROMIUM_EXECUTABLE_PATH`。`PUPPETEER_EXECUTABLE_PATH` 已删除。
- **实际遇到的 Playwright 差异**（均已修）：
  - `ElementHandle.$$` 的相对选择器：`ul.rec-job-list` 上再查
    `ul.rec-job-list li...` 查不到自身，改为 `li.job-card-box`。
  - `page.mouse.wheel` 需要 `(deltaX, deltaY)`，不是 Puppeteer 的对象参数。
  - `page.off` 需要 `(event, handler)`，单参数形式会抛 listener TypeError。
  - XPath 前缀改为 Playwright 的 `xpath=//...`。
  - `waitForFunction` 的 `(fn, options, ...args)` 改为 `(fn, arg, options)`。
- **数据读取**：`page.evaluate` 目前返回的是 mock/真实页面的普通数据对象，Playwright
  JSON 序列化通过；尚未逐字段收窄为白名单（tasks 3.4 保留未勾选）。
- **依赖清理**：auto-chat 包移除 `puppeteer`/`puppeteer-extra`/anonymize-ua；
  laodeng 的 puppeteer peer 改为可选；`@puppeteer/browsers` 仍保留用于浏览器下载。
- **真实运行回归（2026-11-23）**：
  - 旧代码 `page.off(reqHandler)` 在 Puppeteer 下是空操作，`request` 监听器整轮保留；
    迁移时改为 Playwright 要求的 `page.off('request', reqHandler)` 后监听器真的被移除，
    第二页之后不再等待 `joblist` 响应，列表从 30 条一路滚到 385 条。现改为每页创建
    `job-list-page-waiter.mjs` 的 waiter，拿到该页响应后释放；连续 30 秒没有新页请求
    抛 `JOB_LIST_NEXT_PAGE_TIMEOUT`，禁止无等待滚到底部。
  - 列表阶段 AI 判定新增 15 条/批的分批请求。344 条一次性请求会超过
    `explanationMaxTokens`（推理模型的思考 token 也计入），表现为缺少
    match/mismatch/unknown 数组或没有可解析 JSON。分批后每批独立重试、按原下标
    合并决策、逐批回写缓存。
  - 回归测试：`job-list-page-waiter.test.mjs` 5 条；`llm-job-filter-cache.test.mjs`
    新增分批/缓存混合/单批失败 5 条；`mock-auto-chat-ai.spec.ts` 多页用例
    （25 条 / 3 页，断言列表判定至少 3 批且单批不超过页大小）。
- **3.4 完成（2026-11-25）**：新增 `job-page-readers.mjs`，页面函数按显式字段白名单
  返回普通对象：列表 9 字段、`currentJob` 7 字段、详情 `jobInfo` 28 / `bossInfo` 10 /
  `brandComInfo` 12 字段。`__ob__`、函数、未使用字段不再跨 `page.evaluate`；详情取不到
  时跳过当前职位并阻止同一 id 重试。剩余 `__vue__` 读取只返回 DOM handle、字符串或
  布尔值，不涉及对象序列化。补 6 条 reader 单测，mock E2E 覆盖列表/详情读取。
  2026-11-25 真实 BOSS 复核（run 54）处理 3 个详情、1 开聊、2 标记无异常。注意详情 API response
  hook 也会把完整 `zpData` 写入 `job_info_change_log`；它不经过 `page.evaluate`，与页面白名单无关。
