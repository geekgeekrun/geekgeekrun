## 1. bootstrap.ts 换引擎

- [ ] 1.1 `initPuppeteer()` + `puppeteer.launch(...)` → `initBrowser({ browserType:'chromium', executablePath, launchOptions, contextOptions })`；`ignoreHTTPSErrors` 与 `viewport:{width:1440,height:800}` 移入 `contextOptions`（Playwright 里它们是 context 选项）
- [ ] 1.2 `devtools: NODE_ENV==='development'` 无对应 Playwright 选项 → 改为 `launchOptions.args: ['--auto-open-devtools-for-tabs']`，保持同一条件
- [ ] 1.3 cookie 注入：`page.setCookie` 循环 + `sameSite='unspecified'` → `context.addCookies(toPlaywrightCookieList(bossCookies))`
- [ ] 1.4 localStorage 注入换 context 版 `setDomainLocalStorage`
- [ ] 1.5 `page.goto` + `page.waitForNavigation` → `waitForURL`/`waitForLoadState`；保留 `ERR_INTERNET_DISCONNECTED` 的错误识别与改写
- [ ] 1.6 `page.once('close') → browser.process().kill()` → 关闭 context/browser（Playwright 不暴露进程句柄）

## 2. index.ts 换引擎与工具

- [ ] 2.1 `import { Browser, Page } from 'puppeteer'` → Playwright 类型
- [ ] 2.2 `waitForPage(browser, …)` → `@geekgeekrun/utils/playwright/wait.mjs` 的 context 版（本变更是它的首个生产消费方）
- [ ] 2.3 `storeStorage`：`page.cookies()`（Playwright 的 Page 无此方法）→ `context.cookies()` + `toAppCookieList()` 补 `session`，落盘契约不变
- [ ] 2.4 浏览器供给：`process.env.PUPPETEER_EXECUTABLE_PATH = ...` → 显式 `executablePath` 传入基座；`puppeteer-executable-check` 步骤 id 与退出码映射保持不变

## 3. 生命周期改写（本变更最大风险点）

- [ ] 3.1 `mainLoop` 每轮开头的 `browser.process().kill('SIGKILL')` → `close()`；保持 try/catch/finally 吞错并置空的语义，关闭失败不得中断重试外循环
- [ ] 3.2 两处 `browser.close()` 调用点复核（cookie 校验失败分支、落到未登录地址分支），确保与新的关闭路径不重复、不遗漏
- [ ] 3.3 确认 `sendToDaemon` 上报时序与各退出码映射未因改写而变化

## 4. boss-operation.ts

- [ ] 4.1 `import { Page } from 'puppeteer'` → Playwright 类型
- [ ] 4.2 逐点复核 `page.$` ×4、`elementHandle.click()` ×4、`elementHandle.type(text,{delay})`、`page.click(selector)` 在 Playwright 下的语义（均存在，`type`/`click(selector)` 标注 deprecated 但可用）

## 5. 逐点实测差异

- [ ] 5.1 `page.waitForFunction` 签名核对：Puppeteer `(fn, options, ...args)` vs Playwright `(fn, arg, options)`——第 2 步在此踩过坑
- [ ] 5.2 实测 `page.evaluate` 的 `__vue__` 取值（`.main-wrap .chat-user` 等）在 Playwright 下的返回值；有序列化差异则就地收窄为 JSON 可序列化子集，不改业务语义
- [ ] 5.3 `page.waitForResponse` ×2 的 predicate 行为复核（`geetest/validate`、`historyMsg`）

## 6. 验收与回归

- [ ] 6.1 E2E `run-stop-lifecycle.spec.ts` 的「已读不回：运行后立即停止 / 运行中停止 → 浏览器退出且不自动重启」两条通过——它们直接卡住第 3 组的清理改写
- [ ] 6.2 全量 E2E 43 条全绿、跑完 0 残留进程；单测全绿；`build` 与 `build:unpack` 通过
- [ ] 6.3 人工：真实运行已读不回提醒**多轮**（至少经历一次外循环重启），观察浏览器进程数不随轮次累积、反检测未被拦截
- [ ] 6.4 人工：核对 `storeStorage` 落盘的 `boss-cookies.json` 内容与迁移前一致（重点看是否因 `context.cookies()` 取全量而混入非 zhipin 域）
- [ ] 6.5 运行 `openspec validate migrate-read-no-reply-reminder --type change --strict` 通过

## 7. 收尾

- [ ] 7.1 删除 `packages/utils/puppeteer/wait.mjs` 及其单测（本变更后消费方归零）
- [ ] 7.2 核对 `packages/ui` 剩余 Puppeteer 引用：预期只剩开聊核心（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）与刻意保留的 `@puppeteer/browsers`
- [ ] 7.3 归档后更新相关记录（`openspec/KNOWN-ISSUES.md` 如有相关项）
