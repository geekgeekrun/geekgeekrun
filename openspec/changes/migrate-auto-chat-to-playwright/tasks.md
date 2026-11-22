## 1. 基线与对照

- [ ] 1.1 记录迁移前基线：`pnpm test:unit`、`build:unpack` 后目标 E2E（mock 开聊、run-stop-lifecycle）结果，以及一轮真实 BOSS 的职位处理数、开聊数、标记数、落库条数与退出原因。
- [ ] 1.2 清理自动开聊的 Puppeteer 接触面清单：`puppeteer.launch`、`page.*`、`ElementHandle`、`waitForResponse`、`waitForNavigation`、`setCookie/cookies`、`browser.process`、`utils/puppeteer/*`，按迁移顺序分组。
- [ ] 1.3 确认 Playwright 基座可覆盖自动开聊所需能力：Chromium + stealth + laodeng、显式 `executablePath`、cookie/localStorage 注入、`waitForPage`、启动退避与初始化测试页；缺口先补在基座，不复制到核心。

## 2. Worker 与浏览器启动

- [ ] 2.1 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts` 改用 Playwright 基座（参考已读不回 `bootstrap.ts`），显式传 `executablePath`，删除 `process.env.PUPPETEER_EXECUTABLE_PATH`。
- [ ] 2.2 自动开聊的浏览器启动接入 `launchWithBackoff` + `launchBrowserWithInitTest` + `confirmBrowserLaunchRetry`；首轮初始化通过后不再退避/征询的行为与已读不回一致。
- [ ] 2.3 关闭与失联收尾改用 Playwright context/browser；`ownBrowserCloser` 与 `disconnect` 处理器不再调用 Puppeteer 进程句柄。
- [ ] 2.4 运行 mock 开聊 E2E 与 run-stop-lifecycle 两条已读不回/自动开聊生命周期用例，确认 worker 能启动、停止且不自动重启。

## 3. 页面操作迁移

- [ ] 3.1 导航与等待：`waitForNavigation` 改 `waitForURL`/`waitForLoadState`；保留 `ERR_INTERNET_DISCONNECTED` 识别与超时语义。
- [ ] 3.2 响应等待：`waitForResponse` predicate 改 Playwright 签名，所有等待 promise 在点击/触发前创建；`friend/add.json`、详情、来源切换等等待点逐一核对。
- [ ] 3.3 cookie/localStorage：改用 `context.addCookies(toPlaywrightCookieList(...))` 与 `utils/playwright/local-storage.mjs`；删除 `page.setCookie` 与 `utils/puppeteer/local-storage.mjs` 消费。
- [ ] 3.4 列表与详情读取：`page.evaluate` 的 `__vue__` 读取改为 JSON 白名单字段；取不到时按原「无候选/信息不足」路径处理。
- [ ] 3.5 点击与输入：`page.$` / `ElementHandle.click` / `type` / `page.click(selector)` 改为 Playwright locator/元素 API；保留滚动进入视口与 30s 超时修复。
- [ ] 3.6 开聊、标记不合适、AI 判定、缓存读写的调用顺序与重试语义不变；只替换页面操作与等待实现。
- [ ] 3.7 截图、页面枚举与多页面监听改用 `context.pages()` / `context.on('page')`；移除 Puppeteer target 语义。

## 4. mock 与脚本

- [ ] 4.1 `packages/mock-boss-site/scripts/verify-automation-entry.mjs` 与 `verify-ai-cache-page-ops.mjs` 从 `initPuppeteer` 改为 Playwright 基座；mock 站点契约与断言不变。
- [ ] 4.2 更新 mock 开聊 E2E（`e2e/mock-auto-chat*.spec.ts`）以真实 Playwright worker 跑通；验证开聊请求与记录。
- [ ] 4.3 检查 mock 站点 `__vue__` 与真实站点字段差异，必要时补 mock 页面字段；MUST NOT 为通过测试而放宽真实站点断言。

## 5. 验证

- [ ] 5.1 单测：新增/更新页面读取、等待、cookie/localStorage、启动退避相关用例；`pnpm test:unit` 全绿。
- [ ] 5.2 `pnpm test:coverage` 不跌破门槛；新增文件覆盖到可测范围。
- [ ] 5.3 `pnpm --filter geekgeekrun-ui build:unpack` 后跑目标 E2E：mock 开聊、mock 负向、run-stop-lifecycle 自动开聊两条；全绿。
- [ ] 5.4 真实 BOSS 同配置跑一轮：对照 1.1 基线的职位处理、开聊、标记、落库条数与退出原因；差异逐条归因。
- [ ] 5.5 真实 BOSS 多轮/重启场景：确认浏览器进程不累积、SIGKILL/失联收尾正常、反检测未被拦截。

## 6. 清理与规范

- [ ] 6.1 删除 `initPuppeteer` 导出与自动开聊的 `puppeteer`/`puppeteer-extra` 运行期依赖；保留 `playwright-extra`、stealth、laodeng Playwright 适配器与 `@puppeteer/browsers`。
- [ ] 6.2 删除 `packages/utils/puppeteer/` 与对应测试；全仓 grep 确认无 `PUPPETEER_EXECUTABLE_PATH`、`initPuppeteer`、`puppeteer.launch` 残留。
- [ ] 6.3 退役 `puppeteer-extra-plugin-anonymize-ua` 依赖与补丁；确认 `pnpm.patchedDependencies` 只剩 `find-chrome-bin`。
- [ ] 6.4 更新 `browser-automation` / `auto-chat-core` / `process-management` 的主 spec 与 `CLAUDE.md`，写明「自动开聊核心已迁 Playwright，Puppeteer 已移除」。
- [ ] 6.5 运行 `pnpm verify`、`pnpm verify:typecheck-ratchet`、`openspec validate migrate-auto-chat-to-playwright --strict`。
- [ ] 6.6 回填实际做法与偏离原因；若实现改变设计，同步修订 `design.md` 并重新校验。
