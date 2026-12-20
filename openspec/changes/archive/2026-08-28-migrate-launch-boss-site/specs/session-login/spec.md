## MODIFIED Requirements

### Requirement: 凭据消费——向真实浏览器注入

`launchBossSite()`（`--mode=launchBossSite`）SHALL 把存好的会话状态注入真实浏览器，且 SHALL **仅**使用 Playwright 基座（`initBrowser`），不再经由 Puppeteer（该 flow 内 Puppeteer 用法移除、无回退）。

流程 SHALL 为：先 `ensureEditThisCookie()`，再 `readStorageFile` 读出 `boss-cookies.json` 与 `boss-local-storage.json`。浏览器 SHALL 以显式 `executablePath` 供给（经 `getLastUsedAndAvailableBrowser()` 解析，缺失时经浏览器助手 `autoFind` 补齐，仍无则报错退出），MUST NOT 依赖 `PUPPETEER_EXECUTABLE_PATH` 环境变量——Playwright 不读该变量。EditThisCookie SHALL 经基座的扩展预加载能力装载（见 `browser-automation` 的「Chromium 扩展预加载」requirement）。

注入 Cookie 时系统 SHALL 用 `context.addCookies()` 批量注入，注入前 MUST 经 `toPlaywrightCookieList()` 归一：`sameSite` 不属于 `Strict|Lax|None` 的（含既有落盘中的 `'unspecified'`）MUST 被**剥离**而非改写（Playwright 拒收非枚举值，整批注入会失败）；会话 cookie（`session === true` 或 `expires` 为 `-1`/缺失）MUST 剥离 `expires`；缺 `domain`/`path` 的 MUST 以 `url` 兜底。localStorage MUST 通过 context 版 `setDomainLocalStorage(context, 'https://www.zhipin.com/desktop/', bossLocalStorage)` 注入。

凭据来源、`boss-cookies.json`/`boss-local-storage.json` 的落盘格式与读写契约、以及与父进程之间的 fd 3 pipe 协议（出 `SUB_PROCESS_OF_OPEN_BOSS_SITE_READY`/`SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED`、入 `NEW_WINDOW`）SHALL 保持不变。

#### Scenario: 注入前改写 sameSite

- **WHEN** 待注入的 Cookie 含 `'unspecified'` 或 `Strict/Lax/None` 之外的 `sameSite` 值
- **THEN** 系统 SHALL 在 `context.addCookies` 前把该字段**剥离**（Playwright 拒收非枚举值，不再改写为 `'unspecified'`）
- **AND** 整批 cookie 注入 SHALL 成功（不因单条非法值被整批拒收）

#### Scenario: 以假响应注入 localStorage

- **WHEN** context 版 `setDomainLocalStorage` 注入 localStorage 键值
- **THEN** 系统 SHALL 新开一页并经 `page.route` 对所有请求返回 `200 text/plain ':)'` 假响应
- **AND** 在该 origin 下逐键 `localStorage.setItem` 写入后关闭该页

#### Scenario: 注入后打开站点即为已登录态

- **WHEN** 注入完成并打开 `https://www.zhipin.com`
- **THEN** 页面 SHALL 呈现已登录状态（与迁移前 Puppeteer 注入的效果一致）
- **AND** EditThisCookie 扩展 SHALL 已预加载可用

#### Scenario: 浏览器供给缺失时的处置

- **WHEN** `getLastUsedAndAvailableBrowser()` 与浏览器助手 `autoFind` 均未取得可用浏览器
- **THEN** 系统 SHALL 弹出「未找到可用的浏览器」提示并以非零码退出
- **AND** MUST NOT 回退到 Playwright 自带浏览器下载（打包产物内不存在）

#### Scenario: 页面清零后子进程收尾

- **WHEN** 用户关闭站点注入窗口的最后一个页面
- **THEN** 系统 SHALL 关闭 Playwright 上下文（不再依赖 `browser.process().kill()`，Playwright 不暴露该句柄）
- **AND** SHALL 照旧向父进程写 `SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 后退出，不留孤儿进程
