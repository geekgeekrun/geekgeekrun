## ADDED Requirements

### Requirement: Chromium 扩展预加载（CDP `Extensions.loadUnpacked`）

Playwright 基座 SHALL 通过浏览器级 CDP 命令 `Extensions.loadUnpacked` 装载解包扩展（如 EditThisCookie），MUST NOT 使用 `--load-extension` / `--disable-extensions-except` 命令行开关——自 Chrome 137 起**品牌版 Google Chrome** 已硬编码拒绝该开关（二进制内含 `"--load-extension is not allowed in Google Chrome, ignoring."`），无任何 feature flag 可绕过，而应用的浏览器供给正是用户已装的品牌 Chrome。

装载 SHALL 满足以下硬前置（缺一则扩展不生效）：

- 上下文 MUST 为**持久化上下文**（`launchPersistentContext`）且非 headless——扩展在 `browser.newContext()` 的无痕上下文中不可用；
- 连接 MUST 经 `--remote-debugging-pipe`（Playwright 默认如此）。基座 MUST NOT 用 `ignoreDefaultArgs: true` 整包丢弃默认参数，否则该管道参数一并丢失，浏览器窗口能开但 Playwright 连不上、`launch` 超时后浏览器被杀；
- 启动参数中 MUST NOT 保留 Playwright 默认的 `--disable-extensions`（SHALL 以 `ignoreDefaultArgs: ['--disable-extensions']` 精确摘除）——保留它时 `Extensions.loadUnpacked` 虽返回扩展 id，但扩展不会真正启用；
- 启动参数 SHALL 追加 `--enable-unsafe-extension-debugging`。

装载失败 SHALL 视为非致命：系统 SHALL 记录错误并继续（登录采集走 `context.cookies()`、站点注入走 `context.addCookies()`，均不依赖扩展）。

#### Scenario: 品牌版 Google Chrome 上装载扩展

- **WHEN** 以用户已装的品牌版 Google Chrome（137+）启动基座并请求预加载扩展
- **THEN** 系统 SHALL 经 `Extensions.loadUnpacked` 装载该扩展并使其在 `chrome://extensions-internals` 中可见、扩展页面可访问
- **AND** MUST NOT 依赖 `--load-extension`（该开关在此构建上被静默忽略）

#### Scenario: 默认参数不得整包丢弃

- **WHEN** 基座启动带扩展的持久化上下文
- **THEN** 系统 SHALL 仅精确忽略 `--disable-extensions`
- **AND** `--remote-debugging-pipe` 等 Playwright 默认参数 SHALL 保留，`launch` 不得因此超时

#### Scenario: 扩展装载失败不阻断主流程

- **WHEN** `Extensions.loadUnpacked` 抛错（扩展目录缺失、浏览器不支持该 CDP 域等）
- **THEN** 系统 SHALL 记录错误并继续启动流程
- **AND** 登录采集 / 凭据注入 SHALL 不受影响

### Requirement: 站点注入路径的 Playwright 基座与浏览器供给

「打开 BOSS 站点」路径（`--mode=launchBossSite`）SHALL 复用与登录路径同一套 Playwright 基座（`initBrowser`：playwright-extra + stealth + laodeng），MUST NOT 自行装配浏览器或反检测插件栈。

浏览器供给 SHALL 为显式 `executablePath`（复用用户已装 Chromium 系浏览器），MUST NOT 依赖 Playwright 自带浏览器下载、MUST NOT 依赖 `PUPPETEER_EXECUTABLE_PATH` 环境变量。上下文形态 SHALL 为带扩展的持久化上下文（每次一个临时 `user-data-dir`，与迁移前 Puppeteer 临时 profile 等价，浏览器级设置不跨会话保留）。

页面生命周期编排 SHALL 使用 Playwright 语义：新页面监听经 `context.on('page')`（并覆盖启动时已存在的页面），页面枚举经 `context.pages()`，新开页经 `context.newPage()`；MUST NOT 依赖 Puppeteer 的 target 概念或 `browser.process()`（Playwright 不暴露浏览器子进程句柄）。

手动浏览期间的落库行为 SHALL 与迁移前逐条等价：岗位快照与招聘状态、标记不合适、手动开聊、聊天消息四类记录的触发条件、去重与字段 SHALL 不变。

#### Scenario: 站点注入窗口的反检测装配

- **WHEN** 以站点注入模式启动浏览器
- **THEN** 系统 SHALL 经基座装配 stealth 与 laodeng
- **AND** `navigator.webdriver` 未暴露、原生函数 `toString` 无自动化痕迹泄漏

#### Scenario: 新页面自动挂接响应监听

- **WHEN** 用户在站点注入窗口内打开新页面（或启动时已存在页面）
- **THEN** 系统 SHALL 经 `context.on('page')` 为其挂接响应监听
- **AND** 手动浏览产生的四类记录 SHALL 照旧落库

#### Scenario: 不经由 Puppeteer

- **WHEN** 检查该 flow 的依赖与实现
- **THEN** 该 flow SHALL 无 `initPuppeteer` / `puppeteer.launch` / `puppeteer` 类型引用
- **AND** 全仓 Puppeteer 依赖仍保留供未迁移路径（开聊核心、已读不回提醒）使用
