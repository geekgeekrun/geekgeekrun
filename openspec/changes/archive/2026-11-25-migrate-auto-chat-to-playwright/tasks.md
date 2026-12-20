## 1. 基线与对照

- [x] 1.1 记录迁移前基线：`pnpm test:unit`、`build:unpack` 后目标 E2E（mock 开聊、run-stop-lifecycle）结果，以及一轮真实 BOSS 的职位处理数、开聊数、标记数、落库条数与退出原因。
      —— 基线记录：`test:unit` 2221 passed / 1 failed（`singleton.integration` 10s 超时，环境性）；mock 开聊目标用例已记录；真实 BOSS 基线沿用 2026-11-22 落库验收数据。
- [x] 1.2 清理自动开聊的 Puppeteer 接触面清单：`puppeteer.launch`、`page.*`、`ElementHandle`、`waitForResponse`、`waitForNavigation`、`setCookie/cookies`、`browser.process`、`utils/puppeteer/*`，按迁移顺序分组。
      —— 已按「启动 → 导航/等待 → cookie/localStorage → 列表/详情 → 点击/输入 → 开聊/标记 → 截图/关闭」分组核对。
- [x] 1.3 确认 Playwright 基座可覆盖自动开聊所需能力：Chromium + stealth + laodeng、显式 `executablePath`、cookie/localStorage 注入、`waitForPage`、启动退避与初始化测试页；缺口先补在基座，不复制到核心。
      —— `init-browser.mjs` 从登录包移到 `packages/utils/playwright/`，自动开聊直接复用；启动退避/初始化测试页沿用现有实现。

## 2. Worker 与浏览器启动

- [x] 2.1 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts` 改用 Playwright 基座（参考已读不回 `bootstrap.ts`），显式传 `executablePath`，删除 `process.env.PUPPETEER_EXECUTABLE_PATH`。
      —— worker 解析 `browserExecutable` 后传给 `mainLoop(hooks, { executablePath })`；环境变量已删除。
- [x] 2.2 自动开聊的浏览器启动接入 `launchWithBackoff` + `launchBrowserWithInitTest` + `confirmBrowserLaunchRetry`；首轮初始化通过后不再退避/征询的行为与已读不回一致。
      —— `launchBrowserOnce` 改为 `initBrowser` + `launchBrowserWithInitTest`；状态机复用现有退避模块。
- [x] 2.3 关闭与失联收尾改用 Playwright context/browser；`ownBrowserCloser` 与 `disconnect` 处理器不再调用 Puppeteer 进程句柄。
      —— `closeBrowserWindow` 改为关闭 context/browser；worker 的 `disconnect` 与失联收尾 await 关闭。
- [x] 2.4 运行 mock 开聊 E2E 与 run-stop-lifecycle 两条已读不回/自动开聊生命周期用例，确认 worker 能启动、停止且不自动重启。
      —— mock 开聊 6 条、负向 9 条、组合 1 条通过；run-stop-lifecycle 自动开聊 2 条通过。

## 3. 页面操作迁移

- [x] 3.1 导航与等待：`waitForNavigation` 改 `waitForURL`/`waitForLoadState`；保留 `ERR_INTERNET_DISCONNECTED` 识别与超时语义。
      —— 来源切换终点改为 `page.goto` + `waitForLoadState('load')`；`waitForFunction` 签名按 Playwright 调整。
- [x] 3.2 响应等待：`waitForResponse` predicate 改 Playwright 签名，所有等待 promise 在点击/触发前创建；`friend/add.json`、详情、来源切换等等待点逐一核对。
      —— predicate 本身兼容；修正 `page.off` 为 `page.off(event, handler)`，否则滚动翻页时抛 listener TypeError。
- [x] 3.3 cookie/localStorage：改用 `context.addCookies(toPlaywrightCookieList(...))` 与 `utils/playwright/local-storage.mjs`；删除 `page.setCookie` 与 `utils/puppeteer/local-storage.mjs` 消费。
      —— 已替换；`utils/puppeteer/` 已删除。
- [x] 3.4 列表与详情读取：`page.evaluate` 的 `__vue__` 读取改为 JSON 白名单字段；取不到时按原「无候选/信息不足」路径处理。
      —— 新增 `job-page-readers.mjs`：列表 9 字段、`currentJob` 7 字段、详情
      `jobInfo` 28 / `bossInfo` 10 / `brandComInfo` 12 字段；页面函数只返回普通对象，
      未使用字段、`__ob__`、函数不带出。详情缺失时跳过当前职位并阻止同一 id 重试；
      移除未使用的 `expectList` 整对象读取；剩余 `__vue__` 读取只返回 DOM handle、字符串或布尔值。
      6 条 reader 单测；mock AI + regex E2E 8 条通过（6.8m）。
      2026-11-25 21:40–21:42 真实 BOSS run 54（dist-e2e2 白名单构建）复核：3 个详情（1 开聊、2 标记），
      页面读取与落库无序列化错误，mark/chat 记录正常。注：`job_info_change_log` 的完整字段来自
      详情 API response hook（SqlitePlugin），不经过 `page.evaluate`，与本次白名单无关。
- [x] 3.5 点击与输入：`page.$` / `ElementHandle.click` / `type` / `page.click(selector)` 改为 Playwright locator/元素 API；保留滚动进入视口与 30s 超时修复。
      —— 复用 Playwright 兼容的 ElementHandle API；修正 `recommendJobListElProxy.$$` 为相对选择器 `li.job-card-box`。
- [x] 3.6 开聊、标记不合适、AI 判定、缓存读写的调用顺序与重试语义不变；只替换页面操作与等待实现。
      —— 业务代码未改；mock 开聊/标记/组合 E2E 通过。
- [x] 3.7 截图、页面枚举与多页面监听改用 `context.pages()` / `context.on('page')`；移除 Puppeteer target 语义。
      —— 启动页面取 `browserContext.pages()[0]` / `newPage()`；无 target/process 依赖。

## 4. mock 与脚本

- [x] 4.1 `packages/mock-boss-site/scripts/verify-automation-entry.mjs` 与 `verify-ai-cache-page-ops.mjs` 从 `initPuppeteer` 改为 Playwright 基座；mock 站点契约与断言不变。
      —— 两脚本改调 `mainLoop(hooks, { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH })`；esbuild external 规则兼容 laodeng 子路径。
- [x] 4.2 更新 mock 开聊 E2E（`e2e/mock-auto-chat*.spec.ts`）以真实 Playwright worker 跑通；验证开聊请求与记录。
      —— 6 + 9 + 1 条全部通过。
- [x] 4.3 检查 mock 站点 `__vue__` 与真实站点字段差异，必要时补 mock 页面字段；MUST NOT 为通过测试而放宽真实站点断言。
      —— mock 页面字段未改；E2E 断言保持原样。

## 5. 验证

- [x] 5.1 单测：新增/更新页面读取、等待、cookie/localStorage、启动退避相关用例；`pnpm test:unit` 全绿。
      —— 全量 2229 passed / 11 skipped（205 files）；修复了 KI-11 后遗留的集成测试断言。
- [x] 5.2 `pnpm test:coverage` 不跌破门槛；新增文件覆盖到可测范围。
      —— Lines 85.54%；`utils/playwright/init-browser.mjs` 作为真实浏览器装配加入排除项（交 E2E），门槛通过。
- [x] 5.3 `pnpm --filter geekgeekrun-ui build:unpack` 后跑目标 E2E：mock 开聊、mock 负向、run-stop-lifecycle 自动开聊两条；全绿。
      —— mock 开聊 6、负向 9、组合 1、生命周期 2，共 18 条通过。
- [x] 5.4 真实 BOSS 同配置跑一轮：对照 1.1 基线的职位处理、开聊、标记、落库条数与退出原因；差异逐条归因。
      —— 2026-11-23 01:19–01:31 用修复后的新构建跑一轮：34 个职位、16 次开聊、17 个标记、33 条 AI 匹配、1 次运行；
      列表判定 19 批、73 个职位，最大单批 15，未出现 344 条大批；无 LLM JSON 错误/超时/messageBox，
      `error.log` 无新增、Windows 事件日志无崩溃。数量差异归因为本轮在 33 个详情后停止、候选池不同，
      非迁移回归（此前 00:12–00:22 的旧构建运行曾因 344 条单批失败，已由第 7 组修复）。
      2026-11-25 21:14 受控停止补证：从界面启动 run 50，首批评判后调用
      `POST /api/tasks/geekAutoStartWithBossMain/stop`；daemon 广播
      `worker-exited code=1 reason=USER_STOPPED（用户主动停止，source=synthesized, restarting=false）`。
      退出原因已取证。受控运行只新增一条 15 职位列表判定，无详情/开聊/标记数据；API 直启曾因
      runtime 替换成开发版 electron 崩溃（run 49，无业务数据），不影响本轮结论。
- [x] 5.5 真实 BOSS 多轮/重启场景：确认浏览器进程不累积、SIGKILL/失联收尾正常、反检测未被拦截。
      —— 2026-11-25 21:18–21:23 在修复后的新构建上完成：
      多轮 A/B（run 51/52）首批评判时各有 9 个 chrome 子进程，stop 后均为 USER_STOPPED 且进程树清空；
      浏览器重启：强制结束 browser main 22608，worker 存活并拉起新 browser main 7368，旧树退出；
      SIGKILL：强制结束 worker 63264，daemon 广播 code=4294967295 / UNREPORTED_CRASH / restarting=true，
      新 worker 3304 与 browser main 68092 起来，旧 browser 7368 已退出；最终 stop 为 USER_STOPPED、
      restarting=false，无浏览器累积。各轮 login-status-check 均 fulfilled、列表判定正常，反检测未被拦截。

## 6. 清理与规范

- [x] 6.1 删除 `initPuppeteer` 导出与自动开聊的 `puppeteer`/`puppeteer-extra` 运行期依赖；保留 `playwright-extra`、stealth、laodeng Playwright 适配器与 `@puppeteer/browsers`。
      —— auto-chat 包依赖已收敛；根依赖移除 `puppeteer` 与 anonymize-ua，保留 stealth/laodeng 与浏览器下载器。
- [x] 6.2 删除 `packages/utils/puppeteer/` 与对应测试；全仓 grep 确认无 `PUPPETEER_EXECUTABLE_PATH`、`initPuppeteer`、`puppeteer.launch` 残留。
      —— `utils/puppeteer/` 已删除；生产代码无这些调用（仅历史注释/下载器命名保留）。
- [x] 6.3 退役 `puppeteer-extra-plugin-anonymize-ua` 依赖与补丁；确认 `pnpm.patchedDependencies` 只剩 `find-chrome-bin`。
      —— 依赖、补丁文件与 patchedDependencies 条目均已删除。
- [x] 6.4 更新 `browser-automation` / `auto-chat-core` / `process-management` 的主 spec 与 `CLAUDE.md`，写明「自动开聊核心已迁 Playwright，Puppeteer 已移除」。
      —— 三份 delta 已写好，归档时并入主 spec；`CLAUDE.md` 已回填。
- [x] 6.5 运行 `pnpm verify`、`pnpm verify:typecheck-ratchet`、`openspec validate migrate-auto-chat-to-playwright --strict`。
      —— `pnpm verify` 通过，typecheck 100/100，validate 通过。
- [x] 6.6 回填实际做法与偏离原因；若实现改变设计，同步修订 `design.md` 并重新校验。
      —— `design.md` 增加「Implementation Notes」：基座搬家、executablePath、选择器/mouse.wheel/page.off/XPath 差异，
      以及 3.4 的 `__vue__` 白名单收窄（2026-11-25 完成）。

## 7. 真实运行回归修复

- [x] 7.1 列表翻页逐页等待：每页注册/注销 `joblist` request/response waiter；连续滚动超过 60 秒仍无新页请求时报错，禁止无等待滚到底部。
      —— `job-list-page-waiter.mjs` 承接生命周期；`index.mjs` 每页创建、`finally` 释放；5 条 fake EventEmitter 单测通过。
- [x] 7.2 列表 AI 判定分批：未分析职位按 15 条/批拆分请求，决策按原下标合并，缓存逐批回写。
      —— `llm-job-filter-cache.mjs` 新增 `splitIntoBatches` 与 `batchSize`；5 条分批/缓存混合/单批失败单测通过；mock 验证服务同步 15 条批大小。
- [x] 7.3 mock 多页 E2E：25 条职位、前两页全不匹配、目标在第 3 页；断言列表判定至少 3 批且单批不超过页大小。
      —— `e2e/mock-auto-chat-ai.spec.ts` 新增用例；两条 AI 用例在最终构建上通过（30.4s / 50.5s）。
- [x] 7.4 修复后重跑 5.4 与 5.5。
      —— 5.4 已于 2026-11-23 01:19–01:31 在新构建上跑通，2026-11-25 受控停止补证
      `USER_STOPPED`；5.5 多轮/浏览器重启/SIGKILL 于 2026-11-25 21:18–21:23 验证通过。
