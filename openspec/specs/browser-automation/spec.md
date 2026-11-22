# browser-automation Specification

## Purpose
浏览器侧的公共基座：统一装配 puppeteer-extra 与反检测插件栈，提供导航拦截、
localStorage 注入与等待等页面工具，负责浏览器可执行文件的解析与下载、扩展预加载
以及进程启动失败的重试。登录与站点注入已迁到 Playwright 基座，自动开聊核心脚本
仍走 Puppeteer，两个引擎共用本能力提供的供给与工具。

## Requirements

### Requirement: puppeteer-extra 插件栈装配（initPuppeteer）

系统 SHALL 通过 `initPuppeteer()` 作为浏览器自动化的统一装配入口，在生产环境用并行动态 `import()` 加载 `puppeteer-extra` 与三个插件（stealth、laodeng、anonymize-ua），取各自 `default` 导出，并把 `puppeteer` 变量绑定到 puppeteer-extra 的默认导出（支持 `.use()` 插件机制的包装实例，而非原生 puppeteer）。三个插件 MUST 按 **Stealth → Laodeng → Anonymize** 的固定顺序经 `puppeteer.use(...)` 注册，其中 anonymize-ua 以 `{ makeWindows: false }` 装配，装配完成后返回引用供自动开聊核心消费。

#### Scenario: 生产环境装配三插件

- **WHEN** 调用方在启动浏览器前执行 `initPuppeteer()`
- **THEN** `puppeteer-extra`、`puppeteer-extra-plugin-stealth`、`@geekgeekrun/puppeteer-extra-plugin-laodeng`、`puppeteer-extra-plugin-anonymize-ua` 被并行加载，`puppeteer` 绑定到 puppeteer-extra 默认导出，并依次注册 `StealthPlugin()`、`LaodengPlugin()`、`AnonymizeUaPlugin({ makeWindows: false })`

#### Scenario: 插件在页面生命周期被回调

- **WHEN** 装配后的 puppeteer 实例 `launch` 出浏览器并新建页面
- **THEN** puppeteer-extra 按注册顺序回调各插件的 `onBrowser` / `onPageCreated` 等生命周期钩子

### Requirement: 分层反检测手段

系统 SHALL 以互不重叠的三层叠加方式规避反爬检测：`StealthPlugin` 以黑盒方式（无参、无自定义配置）负责抹平浏览器指纹（如 `navigator.webdriver`、`chrome` 对象、plugins/languages）；自研 `LaodengPlugin` 负责函数源码可探测性与 `console` 探测；`AnonymizeUaPlugin` 负责 User-Agent 字符串。三层各自关注不同的检测面。

#### Scenario: 三层职责分工

- **WHEN** 页面在 zhipin.com 上运行并可能遭遇指纹 / 源码 / UA 三类探测
- **THEN** Stealth 抹平 `navigator` 等指纹、Laodeng 使被 hook 的函数仍呈现 `[native code]` 并过滤 console 对象参数、Anonymize 改写 UA，三者叠加生效且互不重叠

### Requirement: laodeng 插件劫持 toString 与过滤 console

自研 `laodeng` 插件 SHALL 以 CommonJS 编写、继承 `PuppeteerExtraPlugin`、插件名为 `"laodeng"`，并将一段自包含的 `stealthScript` 序列化后注入页面上下文。该脚本 MUST 在任何篡改前保存原生 `Function.prototype.toString`，借助不可枚举的 `WeakMap` 登记「被包装函数 → 伪原生源码」，重定义 `Function.prototype.toString` 使被登记函数返回伪源码（否则委托原生），并把被劫持的 toString 自身及辅助函数也登记为原生源码；同时 MUST 把 `console` 的一批方法包装成先将对象类型参数替换为空对象 `{}` 再转调原方法，以阻断 DevTools/CDP 展开对象触发的检测。

#### Scenario: 被 hook 函数谎称原生

- **WHEN** 检测脚本对被 laodeng 包装过的函数（或对 `Function.prototype.toString` 自身）调用 `toString()`
- **THEN** 返回登记的伪原生源码（呈现 `[native code]`），而非真实的包装函数体

#### Scenario: console 对象参数被过滤

- **WHEN** 页面代码用 `console.log` 等方法打印一个对象参数
- **THEN** 该对象参数被替换为空对象 `{}` 后再传给原方法，真实引用不被传递、不会被 DevTools/CDP 展开

#### Scenario: 双重注入覆盖当前与未来文档

- **WHEN** 插件通过 `onBrowser`（遍历所有已存在页面）或 `onPageCreated`（新建页面）触发 `handle(page)`
- **THEN** 对该页先 `evaluate(stealthScript)` 立即注入当前文档（失败时 try/catch 忽略），再 `evaluateOnNewDocument(stealthScript)` 注册为后续每次导航的启动脚本

### Requirement: 页面级工具 block-navigation / local-storage / wait

系统 SHALL 在 `packages/utils/puppeteer/` 下提供三个可复用页面级工具：`blockNavigation(page, predictor)` 开启请求拦截、对主框架导航请求按 `predictor` 决定 `abort`/`continue` 并返回带 `dispose()` 的对象；`setDomainLocalStorage(browser, url, kv)` 通过拦截并伪造 200 响应在目标 origin 下零网络地注入 localStorage；`waitForPage(browser, predicate, options)` 以 `polling` 间隔轮询 `browser.pages()`、命中 `predicate` 即 resolve、`timeout` 到点 reject。

#### Scenario: 锁死站外导航

- **WHEN** 登录页启动方以 `(req) => !req.url().startsWith('https://www.zhipin.com')` 调用 `blockNavigation`
- **THEN** 主框架的站外导航请求被 `abort`，仅放行 zhipin 站内导航，用户被锁在登录流程内

#### Scenario: 零网络注入 localStorage

- **WHEN** 调用 `setDomainLocalStorage(browser, 'https://www.zhipin.com/desktop/', kv)`
- **THEN** 新开页拦截其所有请求并统一伪造为 `200 text/plain` 的 `':)'` 响应，`goto` 后瞬间停在目标 origin，逐项 `localStorage.setItem(kv)` 完成后关页，全程不真正加载 zhipin 页面

#### Scenario: 轮询等待目标页面

- **WHEN** 调用方在点击职位后以 `predicate` 与超时调用 `waitForPage`
- **THEN** 每 `polling` ms 从后向前遍历 `browser.pages()`，命中 `predicate` 的页面被 resolve；超时未命中则 reject 并附带超时毫秒数

### Requirement: 浏览器可执行文件解析与下载

系统 SHALL 通过 `getAnyAvailablePuppeteerExecutable()` 按固定优先级查找可用浏览器：上次用过且文件仍存在的记录 → 期望版本（`EXPECT_CHROMIUM_BUILD_ID`）的缓存下载 → 系统自装且主版本满足 `min = 期望主版本 + 1` 的 Chrome（经 `find-chrome-bin`），命中即（默认）落盘记录，全部落空则清除历史并返回 `null`。当期望版本未缓存时，`checkAndDownloadPuppeteerExecutable()` MUST 在用户确认后先 `uninstall` 残留再从国内镜像 `registry.npmmirror.com` 下载，并透传下载进度回调。上次浏览器记录 MUST 以三行纯文本（executablePath、browser、CONFIG_VERSION）保存，读取时校验文件与路径存在且版本号不低于当前 `CONFIG_VERSION`，否则删除记录返回 `null`。

#### Scenario: 按优先级解析浏览器

- **WHEN** 调用 `getAnyAvailablePuppeteerExecutable()` 且未设 `ignoreCached`
- **THEN** 依次尝试上次记录、期望版本缓存、系统自装 Chrome，任一命中即返回 BrowserInfo；全不命中则移除记录并返回 `null`

#### Scenario: 下载期望版本 Chrome for Testing

- **WHEN** 期望版本未缓存且用户确认继续下载
- **THEN** 先 `uninstall` 再从 `https://registry.npmmirror.com/-/binary/chrome-for-testing` `install` 期望 `buildId`，下载进度经回调透传；用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`

#### Scenario: 下载子进程回传进度与看门狗

- **WHEN** `downloadDependenciesForInit()` 在独立 Electron 进程中运行并经 Electron IPC 回传消息
- **THEN** 节流（500ms）回传 `PUPPETEER_DOWNLOAD_PROGRESS`，进度停滞超过 10 秒看门狗 reject `PROGRESS_NOT_CHANGED_TOO_LONG`；成功则 `app.exit(0)`，失败回传 `PUPPETEER_DOWNLOAD_ENCOUNTER_ERROR`（含 `reason: DEPENDENCY_DOWNLOAD_FAILED`）并以统一失败退出码退出，不再使用退出码 `80`

### Requirement: 依赖补丁（find-chrome-bin 与 anonymize-ua）

系统 SHALL 通过 `pnpm.patchedDependencies` 在安装时自动应用两个与浏览器自动化直接相关的补丁：`find-chrome-bin@2.0.4` 补丁把 `findChromeBinaryOnWin32` 的遍历从 `forEach` 改为 `for...of` 并在首个可访问路径 `break`，使查找优先选用候选前缀顺序中第一个（`LOCALAPPDATA`，即用户级安装）的 Chrome；`puppeteer-extra-plugin-anonymize-ua@2.4.6` 补丁将原 `onPageCreated` 重命名为 `handler` 并新增遍历已存在页面的 `onBrowser` 与转调 `handler` 的新 `onPageCreated`，使插件挂载前就已存在的页面也被改写 UA。

#### Scenario: 优先选用用户级安装的 Chrome

- **WHEN** 系统存在多个可访问的 Chrome 安装路径
- **THEN** 打补丁后的 `for...of` 在候选前缀顺序（`LOCALAPPDATA` 打头）的第一个可访问路径处 `break`，返回用户级安装而非最后一个匹配

#### Scenario: 已存在页面也被改写 UA

- **WHEN** anonymize-ua 插件挂载时浏览器已存在页面（如初始页）
- **THEN** 补丁新增的 `onBrowser` 遍历所有已存在页面逐一 `handler`，对其 `stripHeadless`（把 `HeadlessChrome/` 换为 `Chrome/`）后 `setUserAgent`；因 `makeWindows: false` 保留真实平台 token 以与其它指纹保持自洽

### Requirement: Playwright 浏览器基座（登录路径正式引擎）

系统 SHALL 提供正式的 Playwright 浏览器基座，作为**登录路径的默认引擎**（收敛自 `pilot-playwright-migration` 的试点基座）。该基座 SHALL 与现有 Puppeteer 基座并存，不改写 Puppeteer 相关 requirement。

基座 SHALL 按浏览器分流装配反检测：
- **Chromium** SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，并叠加 laodeng（`addInitScript`）。
- **Firefox** SHALL 使用**原生 `playwright.firefox` 引擎**（不引入 stealth 的 Chromium 专属启动参数与 evasion），叠加 laodeng（`addInitScript`）与一套**自研 evasion**（至少含 `navigator.webdriver` 隐藏）。

基座 SHALL 复用统一的页面工具（导航拦截 / localStorage 注入 / 等待页面 / cookie 字段补齐），并 SHALL 提供**可重复运行的跨浏览器反检测自检**。

#### Scenario: Chromium 经 stealth 通过反检测自检

- **WHEN** 以 Chromium 启动基座并打开页面
- **THEN** `navigator.webdriver` 未暴露
- **AND** 原生函数 `toString` 无自动化痕迹泄漏（laodeng 生效）

#### Scenario: Firefox 经原生引擎 + 自研 evasion 通过反检测自检

- **WHEN** 以 Firefox 启动基座并打开页面
- **THEN** 不注入 Chromium 专属启动参数（不产生多余窗口）
- **AND** `navigator.webdriver` 未暴露、laodeng 生效

#### Scenario: 反检测自检作为迁移回归门

- **WHEN** 运行跨浏览器反检测自检
- **THEN** Chromium 与 Firefox 均 PASS，作为迁移的可重复回归门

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

### Requirement: 浏览器进程启动失败的重试与征询

浏览器进程**启动失败**（`launch` 抛错，包括可执行文件存在但并非浏览器、启动即崩溃、临时 profile 无法创建）时，系统 SHALL 按指数退避重试；成功启动一次后 MUST 立即把计数清零。

本重试与征询**只适用于本次运行的首轮初始化**。首次初始化完成的判据是 **「浏览器初始化测试页面访问」通过**：每次启动 SHALL 把固定内容的测试页写入临时目录、以 `file://` 打开，页面上 `#geekgeekrunBrowserInitResult` 元素的文本（去首尾空白后）SHALL 等于 `GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG`；读到该标记后系统 SHALL 关闭该页面并视为初始化完成。元素缺失、文本为空或不等于标记，一律 MUST 视为该次启动失败。

**「启动浏览器 → 打开测试页 → 读到标记」整体受 15 秒总时限约束**（从启动开始计时）。超时 MUST 视为该次初始化失败，系统 SHALL 关闭该浏览器（包括超时之后才启动完成的进程），随后进入退避重试。测试页在每次尝试结束后 SHALL 被删除。初始化完成之后，系统 MUST NOT 再累计启动失败计数、MUST NOT 再弹征询；此后的启动失败按固定 5 秒间隔重试（沿用外层循环，不另设退避）。

退避节奏 SHALL 为：首次等待 5 秒，之后每次翻倍，封顶 60 秒；**最多尝试 3 次**（首次 + 2 次重试，2 次等待，合计 15 秒）。第 3 次失败之后 MUST NOT 再静默重试。

每次启动失败 MUST 删除该次尝试新建的临时 profile 目录——失败循环不得持续泄漏目录。

次数用尽后，系统 SHALL 以征询弹窗询问是否继续，弹窗 MUST 同时包含**时间窗与次数**（形如「浏览器进程在 xx 秒内重启了 xx 次」）以及「配置可能存在问题」的判断，并 MUST 提供两个选项：

1. **继续运行**，且为默认项：其标签后跟随倒计时，时长 SHALL 等于下一次退避的等待；倒计时结束 MUST 等价于选中该项；
2. **中止执行**。

征询的三种收场：

- 选择继续（或倒计时结束）→ 计数 SHALL 清零，重新开始一轮；
- 选择中止 → 任务 MUST 以 `USER_REFUSED_CONTINUE` 结束，该原因不可重启；
- 征询无法呈现（守护进程不可用等）→ 任务 MUST 以 `BROWSER_LAUNCH_FAILED` 结束，该原因不可重启；系统 MUST NOT 假定用户同意继续。

本要求适用于所有由守护进程派生、需要自行启动浏览器的任务（自动开聊、已读不回）。浏览器启动成功之后发生的运行期故障 MUST NOT 计入本重试计数。

界面直接拉起的一次性动作（例如「手动逛」）SHALL 执行同一初始化测试页校验，但 MUST NOT 进入自动重试或征询：这类进程不归守护进程派生、没有自动重启，失败时 SHALL 提示并结束，由用户决定是否再点一次。

#### Scenario: 连续失败按指数退避

- **WHEN** 浏览器连续启动失败 2 次
- **THEN** 各次重试前的等待 SHALL 依次为 5、10 秒
- **AND** 第 3 次失败后 MUST NOT 再静默重试，MUST 进入征询

#### Scenario: 启动成功即复位

- **WHEN** 浏览器在若干次失败后启动成功，随后再次启动失败
- **THEN** 计数 SHALL 已清零
- **AND** 下一次等待 SHALL 从 5 秒重新开始

#### Scenario: 耗尽后弹窗，默认项带倒计时

- **WHEN** 第 3 次启动失败且征询弹窗成功呈现
- **THEN** 弹窗 SHALL 含「在 xx 秒内重启了 3 次」的时间窗与次数
- **AND** 「继续运行」按钮 SHALL 显示倒计时，时长等于下一次退避的等待
- **AND** 倒计时结束时 MUST 按「继续运行」处理

#### Scenario: 用户选择继续后重新计数

- **WHEN** 用户在弹窗中选「继续运行」
- **THEN** 计数 SHALL 清零，浏览器 SHALL 被再次尝试启动
- **AND** 若再次连续失败 3 次，MUST 再次征询

#### Scenario: 用户选择中止

- **WHEN** 用户在弹窗中选「中止执行」
- **THEN** 任务 SHALL 以 `USER_REFUSED_CONTINUE` 结束
- **AND** MUST NOT 被自动重启

#### Scenario: 征询无法呈现

- **WHEN** 守护进程不可用，征询弹窗无法呈现
- **THEN** 任务 SHALL 以 `BROWSER_LAUNCH_FAILED` 结束
- **AND** MUST NOT 继续重试

#### Scenario: 配置成非浏览器的可执行文件

- **WHEN** 浏览器可执行文件路径指向一个存在且可执行、但并非浏览器的程序
- **THEN** 每次启动尝试 SHALL 被视为失败并进入退避
- **AND** 该次尝试创建的临时 profile 目录 SHALL 被删除
- **AND** 3 次之后 MUST 进入征询，而不是无限重试

#### Scenario: 运行期故障不计入启动重试

- **WHEN** 浏览器启动成功、任务运行一段时间后因页面或网络原因失败并重新启动
- **THEN** 启动失败计数 MUST NOT 因该运行期故障而累积

#### Scenario: 初始化完成之前的失败仍退避

- **WHEN** 首次初始化尚未完成（「浏览器初始化测试页面访问」未通过），浏览器反复启动失败
- **THEN** 系统 SHALL 仍按 5、10 秒退避，并在第 3 次失败后进入征询

#### Scenario: 初始化完成之后的启动失败不再退避、不再征询

- **WHEN** 本次运行已经通过「浏览器初始化测试页面访问」，随后浏览器重启失败
- **THEN** 系统 MUST NOT 累计启动失败计数
- **AND** MUST NOT 弹出征询弹窗
- **AND** 后续重试 SHALL 使用固定 5 秒间隔

#### Scenario: 测试页标记不匹配视为启动失败

- **WHEN** 浏览器能启动，但测试页上的标记不等于 `GEEKGEEKRUN_BROWSER_INIT_DONE_FLAG`
- **THEN** 该次启动 SHALL 计为失败并进入退避
- **AND** MUST NOT 视为首次初始化完成
- **AND** 测试页 SHALL 被关闭

#### Scenario: 测试页通过后关闭页面

- **WHEN** 浏览器打开测试页并读到约定标记
- **THEN** 系统 SHALL 关闭该测试页
- **AND** SHALL 把「浏览器初始化测试页面访问」标记为完成

#### Scenario: 初始化总时限 15 秒

- **WHEN** 从启动浏览器开始计时，15 秒内仍未读到约定标记（启动卡住、页面加载不完或标记不出现）
- **THEN** 系统 SHALL 关闭该浏览器
- **AND** 该次尝试 SHALL 计为初始化失败并进入退避
- **AND** 若浏览器在超时之后才启动完成，系统 SHALL 立即关闭它，不得留下孤儿进程

#### Scenario: 测试页每次写入临时目录并以 file:// 打开

- **WHEN** 一次初始化尝试开始
- **THEN** 系统 SHALL 把测试页内容写入临时目录下的一个新文件
- **AND** SHALL 用 `file://` 协议打开该文件
- **AND** 该次尝试结束后 SHALL 删除这个文件

#### Scenario: 一次性界面动作只校验、不重试

- **WHEN** 用户点击「手动逛」这类由界面直接拉起的一次性动作
- **THEN** 系统 SHALL 执行同一初始化测试页校验
- **AND** 校验失败时 MUST NOT 重试、MUST NOT 弹征询，SHALL 提示后结束
- **AND** 该进程 MUST NOT 被自动重启（它不归守护进程派生）
