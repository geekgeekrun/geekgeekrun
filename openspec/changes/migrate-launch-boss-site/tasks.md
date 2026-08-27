## 0. 硬前置

- [ ] 0.1 完成 `migrate-login-launcher-to-playwright` 剩余项（4.2 打包产物人工验收、5.2 归档后记录）并 `/opsx:archive migrate-login-launcher-to-playwright`，使「Playwright 浏览器基座（登录路径正式引擎）」requirement 进入 main specs

## 1. 前置：cookie 反向转换（纯函数，零风险）

- [ ] 1.1 在 `packages/utils/playwright/cookie.mjs` 新增 `toPlaywrightCookieList()`：剥离非 `Strict|Lax|None` 的 `sameSite`（含 `'unspecified'`）、`session`/`expires === -1` 时剥离 `expires`、缺 `domain`/`path` 时补 `url: 'https://www.zhipin.com/'`、丢弃 Playwright 不认的字段（`session`/`storeId` 等）
- [ ] 1.2 补 `cookie.test.mjs` 用例：`sameSite` 各取值、会话 cookie、缺 `domain`/`path`、与 `toAppCookieList()` 往返一致性

## 2. 引擎替换

- [ ] 2.1 `LAUNCH_BOSS_SITE/index.ts` 改用 `initBrowser({ browserType:'chromium', executablePath, enableExtensions:[editThisCookieExtensionPath] })`，删除 `initPuppeteer()` 与 `puppeteer.launch({ pipe:true, enableExtensions })`
- [ ] 2.2 浏览器供给：flow 内 `getLastUsedAndAvailableBrowser()` → 无则 `configWithBrowserAssistant({ autoFind:true })` → 仍无则弹错退出（与登录 flow 一致）
- [ ] 2.3 cookie 注入：逐条 `page.setCookie` + `sameSite='unspecified'` → `context.addCookies(toPlaywrightCookieList(bossCookies))`
- [ ] 2.4 localStorage 注入：`setDomainLocalStorage(browser, ...)`（puppeteer 版）→ `@geekgeekrun/utils/playwright/local-storage.mjs`（context 版）
- [ ] 2.5 删除 `import { Target } from 'puppeteer'` 及该 flow 内其余 Puppeteer 类型/API 引用

## 3. 页面与进程编排改写

- [ ] 3.1 `browser.on('targetcreated')` → `context.on('page')`，并对启动时已存在的页面补挂监听（`attachRequestsListener` 改接收 `Page` 而非 `Target`）
- [ ] 3.2 页面计数与收尾：`browser.on('targetdestroyed')` + `browser.process().kill()` → `page.on('close')` 自行计数 + `context.close()`；`SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 与 `process.exit(0)` 时序不变
- [ ] 3.3 `NEW_WINDOW` 消息：`browser.newPage()` → `context.newPage()`；`browser.pages()` → `context.pages()`
- [ ] 3.4 `OPEN_SETTING_WINDOW/ipc/index.ts` spawn `--mode=launchBossSite` 处清理 `PUPPETEER_EXECUTABLE_PATH` 浏览器路径注入（不改 `find-chrome-bin` 自身的环境变量探测行为）

## 4. 逐点实测 `page.evaluate`

- [ ] 4.1 实测 9 处字符串表达式 evaluate（`.job-detail-box`/`.main-wrap`/`.chat-record` 的 `__vue__` 取值、`page.content()`）在 Playwright 下的返回值；出现序列化差异的就地收窄为 JSON 可序列化子集，不改业务语义

## 5. 验收与回归

- [ ] 5.1 反检测自检 Chromium PASS（自动化，沿用 `e2e/anti-detection.spec.ts`）
- [ ] 5.2 人工：真实 zhipin 站点注入——打开即为已登录态、EditThisCookie 扩展在工具栏可用（品牌版 Google Chrome 上验证，这是 CDP 通道的关键回归点）
- [ ] 5.3 人工：手动浏览记录四类落库与迁移前一致——岗位快照+招聘状态（`job/detail.json`、`job_detail/*.html`）、标记不合适（`negativefeedback/save.json`）、手动开聊（`friend/add.json`）、聊天消息（`historyMsg`）
- [ ] 5.4 人工：`NEW_WINDOW` 从设置窗打开指定 URL 正常；关闭最后一个页面后子进程正常退出、无孤儿进程
- [ ] 5.5 按基线复跑单测 + E2E 全绿；`pnpm --filter geekgeekrun-ui build` 通过
- [ ] 5.6 运行 `openspec validate migrate-launch-boss-site --type change --strict` 通过

## 6. 收尾

- [ ] 6.1 判定 `packages/utils/puppeteer/*`（`block-navigation`/`local-storage`/`wait`）去留：确认无引用则随本变更删除（含单测），否则标注「等最后一个 Puppeteer 调用点迁完再删」
- [ ] 6.2 核对 `packages/ui` 是否还有 Puppeteer 引用（预期仅剩开聊核心与已读不回两条路径）
- [ ] 6.3 归档后更新相关记录（`openspec/KNOWN-ISSUES.md` 如有相关项）
