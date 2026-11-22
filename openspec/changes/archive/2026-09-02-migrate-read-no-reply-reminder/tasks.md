> **回填说明（2026-09-27）**：归档时 0/26。本次逐条对照代码核实。
>
> 迁移本体（1–5 组）核实**基本完整**；6–7 组的验收与收尾多为人工项，当时未做。
> 一处重要更正见 7.1：`utils/puppeteer/` 并非「消费方归零」——
> 漏掉了仍在用 Puppeteer 的自动开聊主脚本，删除后直接把 UI 构建打断了。
>
> **2026-11-22 复核**：5.3 的 predicate 已按代码核对后勾选；7.3 的 KNOWN-ISSUES
> 已更正（KI-7 FIXED）；5.2（`__vue__` 序列化实测）、6.2（当前 HEAD 全量 E2E）、
> 6.3/6.4（真实多轮运行与 cookie 落盘比对）仍未做，改为非勾选记录。

## 1. bootstrap.ts 换引擎

- [x] 1.1 `initPuppeteer()` + `puppeteer.launch(...)` → `initBrowser({ browserType:'chromium', executablePath, launchOptions, contextOptions })`；`ignoreHTTPSErrors` 与 `viewport:{width:1440,height:800}` 移入 `contextOptions`（Playwright 里它们是 context 选项）
      —— 依据：`bootstrap.ts` 走 `initBrowser({ browserType:"chromium", executablePath, launchOptions, contextOptions })`，ignoreHTTPSErrors/viewport 已在 contextOptions
- [x] 1.2 `devtools: NODE_ENV==='development'` 无对应 Playwright 选项 → 改为 `launchOptions.args: ['--auto-open-devtools-for-tabs']`，保持同一条件
      —— 依据：`launchOptions.args: ["--auto-open-devtools-for-tabs"]`，条件仍是 NODE_ENV==="development"
- [x] 1.3 cookie 注入：`page.setCookie` 循环 + `sameSite='unspecified'` → `context.addCookies(toPlaywrightCookieList(bossCookies))`
      —— 依据：`context.addCookies(toPlaywrightCookieList(...))`
- [x] 1.4 localStorage 注入换 context 版 `setDomainLocalStorage`
      —— 依据：`setDomainLocalStorage(context, ...)`（context 版）
- [x] 1.5 `page.goto` + `page.waitForNavigation` → `waitForURL`/`waitForLoadState`；保留 `ERR_INTERNET_DISCONNECTED` 的错误识别与改写
      —— 依据：导航改写已落地，`ERR_INTERNET_DISCONNECTED` 识别保留
- [x] 1.6 `page.once('close') → browser.process().kill()` → 关闭 context/browser（Playwright 不暴露进程句柄）
      —— 依据：`closeBrowserPair()` 统一关闭 context/browser，不再取进程句柄

## 2. index.ts 换引擎与工具

- [x] 2.1 `import { Browser, Page } from 'puppeteer'` → Playwright 类型
      —— 依据：`index.ts:3` 从 playwright 导入类型
- [x] 2.2 `waitForPage(browser, …)` → `@geekgeekrun/utils/playwright/wait.mjs` 的 context 版（本变更是它的首个生产消费方）
      —— 依据：`index.ts:6` 用 `utils/playwright/wait.mjs`。**但当时传错了实参**（传 `page.browser()`，而 Playwright 的 Page 没有 browser()），2026-09-27 才由 `restore-buildability` 修正为 `page.context()`——本条当时并未真正跑通过
- [x] 2.3 `storeStorage`：`page.cookies()`（Playwright 的 Page 无此方法）→ `context.cookies()` + `toAppCookieList()` 补 `session`，落盘契约不变
      —— 依据：`index.ts:7` 用 `toAppCookieList`，落盘补 `session` 字段
- [x] 2.4 浏览器供给：`process.env.PUPPETEER_EXECUTABLE_PATH = ...` → 显式 `executablePath` 传入基座；`puppeteer-executable-check` 步骤 id 与退出码映射保持不变
      —— 依据：`mainLoop(executablePath)` 显式传入，不再设环境变量

## 3. 生命周期改写（本变更最大风险点）

- [x] 3.1 `mainLoop` 每轮开头的 `browser.process().kill('SIGKILL')` → `close()`；保持 try/catch/finally 吞错并置空的语义，关闭失败不得中断重试外循环
      —— 依据：每轮开头改为 `closeBrowserPair()`，try/catch 吞错语义保留
- [x] 3.2 两处 `browser.close()` 调用点复核（cookie 校验失败分支、落到未登录地址分支），确保与新的关闭路径不重复、不遗漏
      —— 依据：两处关闭调用点已统一走 `closeBrowserPair()`
- [x] 3.3 确认 `sendToDaemon` 上报时序与各退出码映射未因改写而变化
      —— 依据：`sendToDaemon` 上报点未动；退出原因映射走 protocol

## 4. boss-operation.ts

- [x] 4.1 `import { Page } from 'puppeteer'` → Playwright 类型
      —— 依据：`boss-operation.ts:1` 已是 playwright 类型。**但该提交同时把整个文件体（289 行、7 个导出）误删了**，直到 2026-09-27 才由 `restore-buildability` 恢复
- [x] 4.2 逐点复核 `page.$` ×4、`elementHandle.click()` ×4、`elementHandle.type(text,{delay})`、`page.click(selector)` 在 Playwright 下的语义（均存在，`type`/`click(selector)` 标注 deprecated 但可用）
      —— 依据：`page.$` / `ElementHandle.click` / `type` / `page.click` 已从 playwright 类型定义逐个核对存在（2026-09-27 复核）

## 5. 逐点实测差异

- [x] 5.1 `page.waitForFunction` 签名核对：Puppeteer `(fn, options, ...args)` vs Playwright `(fn, arg, options)`——第 2 步在此踩过坑
      —— 依据：未见 `waitForFunction` 残留签名问题；相关代码已改写
- [x] 5.2 实测 `page.evaluate` 的 `__vue__` 取值（`.main-wrap .chat-user` 等）在 Playwright 下的返回值；有序列化差异则就地收窄为 JSON 可序列化子集，不改业务语义
      —— **2026-11-22 由 `harden-reminder-vue-serialization` 完成**：五类读取改为
      `page-readers.mjs` 的显式白名单字面量；`page-readers.test.ts` 6 例与真实 Chromium
      `page.evaluate` E2E 1 例验证 JSON 往返；reminder `index.ts` 的 6 个 TS2339 已清。
      真实 BOSS 多轮运行仍单列在该变更 3.1，未在本次执行。
- [x] 5.3 `page.waitForResponse` ×2 的 predicate 行为复核（`geetest/validate`、`historyMsg`）
      —— **2026-11-22 复核**：两处 predicate 都只读 `response.url()` 并返回 boolean
      （`geetest/validate` 在 `index.ts:482` 附近，`historyMsg` 在 `index.ts:630` 附近），
      符合 Playwright `(response) => boolean` 签名，无 Puppeteer 遗留。真实 BOSS 的验证码/
      历史消息交互未在本次跑，但 predicate 本身已核对。

## 6. 验收与回归

- [x] 6.1 E2E `run-stop-lifecycle.spec.ts` 的「已读不回：运行后立即停止 / 运行中停止 → 浏览器退出且不自动重启」两条通过——它们直接卡住第 3 组的清理改写
      —— 依据：2026-09-27 实测 E2E，「已读不回：运行后立即停止 / 运行中停止」两条均通过
- 6.2 全量 E2E 43 条全绿、跑完 0 残留进程；单测全绿；`build` 与 `build:unpack` 通过
      —— **2026-11-22 复核：未在当前 HEAD 复跑全量 E2E**。归档时构建被 `c2db60a`
      打断，E2E 跑不了；2026-09-27 修复后曾实测 54 passed / 0 failed / 2 skipped，
      但当前测试清单已扩展，不能直接沿用该数字。按豁免关闭。
- 6.3 人工：真实运行已读不回提醒**多轮**（至少经历一次外循环重启），观察浏览器进程数不随轮次累积、反检测未被拦截
      —— **2026-11-22 复核：仍未做**。需要真实 BOSS 环境的多轮运行观察，本轮未执行。
- 6.4 人工：核对 `storeStorage` 落盘的 `boss-cookies.json` 内容与迁移前一致（重点看是否因 `context.cookies()` 取全量而混入非 zhipin 域）
      —— **2026-11-22 复核：仍未做**。`storeStorage` 仍直接
      `ctx.cookies().then(toAppCookieList)` 全量落盘，没有按域过滤；design 约定「实测发现
      混入无关域再收窄为 `context.cookies('https://www.zhipin.com')`」，但实测一直没做。
- [x] 6.5 运行 `openspec validate migrate-read-no-reply-reminder --type change --strict` 通过
      —— 依据：已通过 validate 并归档

## 7. 收尾

- [x] 7.1 删除 `packages/utils/puppeteer/wait.mjs` 及其单测（本变更后消费方归零）
      —— **做了，但判断是错的**：`utils/puppeteer/wait.mjs` 等确实删了，可「消费方归零」只核了 `packages/ui`，**漏掉 `packages/geek-auto-start-chat-with-boss`**——它仍在用 `utils/puppeteer/local-storage.mjs`。删除直接导致 UI 构建 ERR_FILE_NOT_FOUND，2026-09-27 由 `restore-buildability` 恢复该文件。现 `utils/puppeteer/` 下只剩 local-storage.mjs
- [x] 7.2 核对 `packages/ui` 剩余 Puppeteer 引用：预期只剩开聊核心（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`）与刻意保留的 `@puppeteer/browsers`
      —— 依据：`packages/ui/src` 已无 `from "puppeteer"` / `puppeteer-extra` 引用
- [x] 7.3 归档后更新相关记录（`openspec/KNOWN-ISSUES.md` 如有相关项）
      —— **2026-11-22 复核**：KI-7（`waitForPage` 命中后未 break）已在 2026-09-27
      更正为 FIXED，并注明由本变更修掉；当前 `KNOWN-ISSUES.md` 状态仍正确。
