## Context

全量迁移第 1 步（`migrate-login-launcher-to-playwright`）已把登录启动器切成 Playwright，并沉淀出可复用件：`init-browser.mjs`（playwright-extra + stealth + laodeng + `executablePath`）、`utils/playwright/{block-navigation,local-storage,wait,cookie}.mjs`、`laodeng/playwright.mjs`、跨浏览器反检测自检。

本变更是第 2 步，目标 `LAUNCH_BOSS_SITE`。现状（`packages/ui/src/main/flow/LAUNCH_BOSS_SITE/index.ts`，439 行）：

- `initPuppeteer()` → `puppeteer.launch({ headless: false, pipe: true, enableExtensions: [editThisCookieExtensionPath] })`
- 浏览器路径来自父进程注入的 `PUPPETEER_EXECUTABLE_PATH`（`OPEN_SETTING_WINDOW/ipc/index.ts` spawn 时设置）
- `page.setCookie()` 逐条注入（`sameSite` 一律改写 `'unspecified'`）+ `setDomainLocalStorage(browser, 'https://www.zhipin.com/desktop/', kv)`
- `browser.on('targetcreated')` 给每个新页面挂 `page.on('response')` 监听，落库四类记录；`browser.on('targetdestroyed')` 在页面清零时 `browser.process().kill()` 并经 fd 3 pipe 通知父进程
- fd 3 pipe 协议：出 `SUB_PROCESS_OF_OPEN_BOSS_SITE_READY` / `SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED`，入 `NEW_WINDOW`

参照现状：`openspec/specs/session-login`（「凭据消费——向真实浏览器注入」）、`openspec/specs/browser-automation`。

## Goals / Non-Goals

**Goals:**
- `LAUNCH_BOSS_SITE` 仅走 Playwright 基座，移除该 flow 内全部 Puppeteer 用法（含 `puppeteer` 类型引用），行为逐条等价。
- 把「扩展预加载经 CDP `Extensions.loadUnpacked`」这一既有实现补进 spec（当前无 requirement 描述，且极易被后人误改回 `--load-extension`）。
- 浏览器供给统一为显式 `executablePath`，去掉对 `PUPPETEER_EXECUTABLE_PATH` 的隐式依赖。
- 补齐 Playwright 方向的 cookie 转换（`toPlaywrightCookieList`），使 `boss-cookies.json` 能被 `context.addCookies` 接受。

**Non-Goals:**
- 不迁移开聊核心（`initPuppeteer`/`mainLoop`）、已读不回提醒。
- 不动 `DOWNLOAD_DEPENDENCIES`：`@puppeteer/browsers` 是浏览器**下载器**（自定义 `cacheDir` + npmmirror 镜像 + 进度回调），Playwright 无等价 JS API，保留。
- 不移除全仓 `puppeteer`/`puppeteer-extra` 依赖与 `patches/`（收尾变更）。`puppeteer-extra-plugin-stealth` 长期保留。
- 不改 fd 3 pipe 协议、不改渲染层交互、不改落库 schema。

## Decisions

**决策 1：硬前置——先归档 `migrate-login-launcher-to-playwright`。**
- 本变更的 `browser-automation` delta 要在「Playwright 浏览器基座（登录路径正式引擎）」既有语境上增补 requirement；该 requirement 目前只存在于上一变更的 delta 里，未进 main specs。
- 上一变更尚有未完成项（4.2 打包产物人工验收、5.2 归档后记录）。**apply 前置**：完成并 `/opsx:archive migrate-login-launcher-to-playwright`。

**决策 2：站点注入用持久化上下文（沿用基座的扩展分支），不新增基座形态。**
- 扩展只在**默认（持久化）上下文**可用，`browser.newContext()` 的无痕上下文里不可用；而站点注入必须带 EditThisCookie（它是本 flow 的既有 UX）。故走 `initBrowser` 已有的 `enableExtensions` 分支（临时 `user-data-dir` + `launchPersistentContext`）。
- 与现状等价：Puppeteer 侧 `puppeteer.launch` 未指定 `userDataDir`，本来也是每次一个临时 profile，用户在该窗口内的浏览器级设置本就不跨会话保留。

**决策 3：cookie 注入改为 `context.addCookies`，并新增 `toPlaywrightCookieList()`。**
- Playwright 的 `addCookies` 校验严格：`sameSite` 仅接受 `Strict|Lax|None`（现状写入的 `'unspecified'` 会**直接抛错**）、且 `url` 或 `domain`+`path` 二者必给其一、`expires` 为数字秒。
- 转换规则（与 `toAppCookieList()` 互为反向，同放 `packages/utils/playwright/cookie.mjs`）：
  - `sameSite` 不在 `Strict|Lax|None` 内（含 `'unspecified'`/缺失）→ **剥离该字段**（等价于放开同站限制，与现状 `'unspecified'` 的意图一致）。
  - `session === true` 或 `expires` 缺失/`-1` → 剥离 `expires`（会话 cookie）。
  - 无 `domain`/`path` 时按 `https://www.zhipin.com/` 补 `url`，避免整批注入被拒。
  - 丢弃 Playwright 不认的多余字段（`session`、`storeId` 等），避免类型校验失败。
- 落盘格式与 `boss-cookies.json` 契约**不变**——转换只发生在注入前。

**决策 4：进程收尾从 `browser.process().kill()` 改为上下文关闭，pipe 协议不变。**
- Playwright 不暴露浏览器子进程句柄。改为：`context.on('close')`/页面清零时 `await context.close()`（持久化上下文下 `browser.close()` 等价），随后照旧写 `SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 并 `process.exit(0)`；父进程仍用 `process.kill(pid)` 兜底收尾。
- 判定「页面清零」由 `browser.on('targetdestroyed')` 改为 `context.on('page')` + `page.on('close')` 自行计数（Playwright 无 target 概念）。

**决策 5：浏览器供给显式化——flow 内取 `executablePath`，不再靠环境变量。**
- Playwright 不读 `PUPPETEER_EXECUTABLE_PATH`；若沿用环境变量，Playwright 会去找自带浏览器并在打包产物里失败。
- 与登录 flow 对齐：flow 内 `getLastUsedAndAvailableBrowser()` → 无则 `configWithBrowserAssistant({ autoFind: true })` → 仍无则弹错退出。父进程 spawn 处相应清理浏览器路径注入。
- 注意：`find-chrome-bin` 内部也会优先读 `PUPPETEER_EXECUTABLE_PATH`/`CHROMIUM_EXECUTABLE_PATH`；清理时**只**去掉本 flow 的供给依赖，不改 `find-chrome-bin` 的探测行为。

**决策 6：`page.evaluate` 的字符串表达式形式保留，逐点验证。**
- 本 flow 大量用 `page.evaluate('document.querySelector(".job-detail-box").__vue__.data')` 取 Vue 实例数据。Playwright 同样支持字符串表达式，但对返回值的可序列化要求更严（不可序列化处 Puppeteer 往往得到 `undefined`，Playwright 可能抛错）。
- 决策：**不重写取值方式**（避免把引擎迁移和业务改写混在一起），改为在 apply 期对这 9 处逐一实测；确有序列化差异的，就地收窄为显式取标量/JSON 可序列化子集。

**决策 7：`utils/puppeteer/*` 的去留在本变更判定，但不强行删除。**
- 本变更后 `setDomainLocalStorage`（puppeteer 版）等再无消费方。是否删除取决于开聊核心/已读不回的后续迁移节奏；若确认无引用，可随本变更删除并移除其单测，否则明确标注「等最后一个 Puppeteer 调用点迁完再删」。

## Risks / Trade-offs

- [长会话反检测有效性] 站点注入窗口供用户长时间手动浏览，暴露面比登录短会话大 → 反检测自检把关 + 真实环境人工验收（长时间浏览、翻页、开聊、标记不合适各走一遍）。
- [`__vue__` 取值的序列化差异] → apply 期逐点实测，必要时收窄返回值；这是 9 处调用里唯一可能需要业务侧微调的地方。
- [cookie 注入整批失败] Playwright `addCookies` 一条不合法即整批抛错，风险高于 Puppeteer 的逐条注入 → `toPlaywrightCookieList` 兜底补 `url`/剥离非法字段，并补纯函数单测；注入后以「打开 zhipin 已登录态」验证。
- [进程收尾时序] 从 `process().kill()` 改为 `context.close()` 后，父子进程收尾顺序变化可能导致窗口关闭后子进程残留 → 保留父进程 `process.kill` 兜底，并在验收中确认无孤儿进程。
- [扩展预加载在长会话下的稳定性] CDP `loadUnpacked` 装载的扩展在浏览器重启/崩溃后不会自动回来（不同于 profile 内安装）→ 站点注入窗口生命周期内不重启浏览器，可接受。

## Migration Plan

0. **硬前置**：完成并归档 `migrate-login-launcher-to-playwright`。
1. 补 `toPlaywrightCookieList()` + 单测（纯函数，可先做、零风险）。
2. `LAUNCH_BOSS_SITE` 引擎替换：`initBrowser` + `executablePath` + `enableExtensions`；cookie/localStorage 注入换实现。
3. 编排改写：`targetcreated` → `context.on('page')`；页面计数与进程收尾；`NEW_WINDOW` 开新页。
4. 父进程 spawn 处清理浏览器路径注入。
5. 逐点实测 9 处 `page.evaluate` 取值，必要时收窄。
6. 验收：反检测自检 PASS（自动化）；真实 zhipin 站点注入 + 手动浏览记录四类落库 + 扩展可用（人工）。
7. 回归：按基线复跑单测 + E2E，UI 打包构建通过。
8. 判定 `utils/puppeteer/*` 去留；更新 specs delta。

## Open Questions

- `utils/puppeteer/*` 是否随本变更删除，取决于开聊核心迁移排期——apply 时按实际引用情况定。
- 站点注入窗口是否需要保留持久化 profile（跨会话保留浏览器设置）？现状为临时 profile，本变更保持等价，如有用户诉求另开变更。
- EditThisCookie 在站点注入路径的实际使用率如何？若极低，后续可考虑去掉该 UX（本变更不动）。
