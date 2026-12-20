## 0. 硬前置

- [x] 0.1 完成 `migrate-login-launcher-to-playwright` 剩余项（4.2 打包产物人工验收、5.2 归档后记录）并 `/opsx:archive migrate-login-launcher-to-playwright`，使「Playwright 浏览器基座（登录路径正式引擎）」requirement 进入 main specs

## 1. 前置：cookie 反向转换（纯函数，零风险）

- [x] 1.1 在 `packages/utils/playwright/cookie.mjs` 新增 `toPlaywrightCookieList()`：剥离非 `Strict|Lax|None` 的 `sameSite`（含 `'unspecified'`）、`session`/`expires === -1` 时剥离 `expires`、缺 `domain`/`path` 时补 `url: 'https://www.zhipin.com/'`、丢弃 Playwright 不认的字段（`session`/`storeId` 等）
- [x] 1.2 补 `cookie.test.mjs` 用例：`sameSite` 各取值、会话 cookie、缺 `domain`/`path`、与 `toAppCookieList()` 往返一致性

## 2. 引擎替换

- [x] 2.1 `LAUNCH_BOSS_SITE/index.ts` 改用 `initBrowser({ browserType:'chromium', executablePath, enableExtensions:[editThisCookieExtensionPath] })`，删除 `initPuppeteer()` 与 `puppeteer.launch({ pipe:true, enableExtensions })`
- [x] 2.2 浏览器供给：flow 内 `getLastUsedAndAvailableBrowser()` → 无则 `configWithBrowserAssistant({ autoFind:true })` → 仍无则弹错退出（与登录 flow 一致）
- [x] 2.3 cookie 注入：逐条 `page.setCookie` + `sameSite='unspecified'` → `context.addCookies(toPlaywrightCookieList(bossCookies))`
- [x] 2.4 localStorage 注入：`setDomainLocalStorage(browser, ...)`（puppeteer 版）→ `@geekgeekrun/utils/playwright/local-storage.mjs`（context 版）
- [x] 2.5 删除 `import { Target } from 'puppeteer'` 及该 flow 内其余 Puppeteer 类型/API 引用

## 3. 页面与进程编排改写

- [x] 3.1 `browser.on('targetcreated')` → `context.on('page')`，并对启动时已存在的页面补挂监听（`attachRequestsListener` 改接收 `Page` 而非 `Target`）
- [x] 3.2 页面计数与收尾：`browser.on('targetdestroyed')` + `browser.process().kill()` → `page.on('close')` 自行计数 + `context.close()`；`SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 与 `process.exit(0)` 时序不变
- [x] 3.3 `NEW_WINDOW` 消息：`browser.newPage()` → `context.newPage()`；`browser.pages()` → `context.pages()`
- [x] 3.4 `OPEN_SETTING_WINDOW/ipc/index.ts` spawn `--mode=launchBossSite` 处清理 `PUPPETEER_EXECUTABLE_PATH` 浏览器路径注入（不改 `find-chrome-bin` 自身的环境变量探测行为）

## 4. 逐点实测 `page.evaluate`

- [x] 4.1 实测 9 处字符串表达式 evaluate（`.job-detail-box`/`.main-wrap`/`.chat-record` 的 `__vue__` 取值、`page.content()`）在 Playwright 下的返回值；出现序列化差异的就地收窄为 JSON 可序列化子集，不改业务语义

## 5. 验收与回归

- [x] 5.1 反检测自检 Chromium PASS（自动化，沿用 `e2e/anti-detection.spec.ts`）
- [x] 5.2 人工：真实 zhipin 站点注入——打开即为已登录态、EditThisCookie 扩展在工具栏可用（品牌版 Google Chrome 上验证，这是 CDP 通道的关键回归点）
- [x] 5.3 人工：手动浏览记录四类落库与迁移前一致——岗位快照+招聘状态（`job/detail.json`、`job_detail/*.html`）、标记不合适（`negativefeedback/save.json`）、手动开聊（`friend/add.json`）、聊天消息（`historyMsg`）
- [x] 5.4 人工：`NEW_WINDOW` 从设置窗打开指定 URL 正常；关闭最后一个页面后子进程正常退出、无孤儿进程
- [x] 5.5 复跑全绿：单测 632（基线 631 + cookie 反向转换 6 − 删除的 puppeteer/block-navigation 5）、E2E **43 全绿零 skip**（需 `build:unpack` 产物 + `npx playwright install`；Apple Silicon 上经 `GGR_E2E_APP_PATH` 指向 `dist/mac-arm64/`），`build` 与 `build:unpack` 均通过
- [x] 5.6 运行 `openspec validate migrate-launch-boss-site --type change --strict` 通过

## 6. 收尾

- [x] 6.1 判定 `packages/utils/puppeteer/*` 去留：`block-navigation`（上一变更把登录路径切走后已成孤儿，零引用）连同单测删除；`local-storage`（READ_NO_REPLY/bootstrap + 开聊核心）与 `wait`（READ_NO_REPLY/index）仍有消费方，就地标注「等这些路径迁完再删」
- [x] 6.2 核对 `packages/ui` 的 Puppeteer 引用：实质引用仅剩开聊核心（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）与已读不回（`READ_NO_REPLY_AUTO_REMINDER_MAIN`），外加刻意保留的 `@puppeteer/browsers`（下载器）；顺手清掉 `cookieAssistantWindow.ts` 里对已迁移登录子进程注入 `PUPPETEER_EXECUTABLE_PATH` 的死代码（上一变更遗留）
- [x] 6.3 KNOWN-ISSUES 记入 KI-10（find-chrome-bin 版本正则认不出 Chrome for Testing，POSIX 限定、影响很小、判定暂不修）
