# browser-automation Specification

## Purpose
浏览器侧的公共基座：统一装配 puppeteer-extra 与反检测插件栈，提供导航拦截、
localStorage 注入与等待等页面工具，负责浏览器可执行文件的解析与下载、扩展预加载
以及进程启动失败的重试。登录与站点注入已迁到 Playwright 基座，自动开聊核心脚本
仍走 Puppeteer，两个引擎共用本能力提供的供给与工具。

## Requirements

### Requirement: 分层反检测手段

系统 SHALL 以互不重叠的层次叠加方式规避反爬检测：Playwright Chromium 流程 SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，以黑盒方式抹平浏览器指纹（如 `navigator.webdriver`、`chrome` 对象、plugins/languages）；自研 laodeng（Playwright 适配器）负责函数源码可探测性与 `console` 探测；Firefox 流程 MUST NOT 套用 Chromium 专属 stealth 参数，SHALL 使用原生引擎 + laodeng + 自研 evasion。User-Agent SHALL 由 Playwright 原生 `newContext({ userAgent })` 控制，MUST NOT 依赖 `puppeteer-extra-plugin-anonymize-ua`。

#### Scenario: 三层职责分工

- **WHEN** 页面在 zhipin.com 上运行并可能遭遇指纹 / 源码 / UA 三类探测
- **THEN** Stealth 抹平 `navigator` 等指纹、laodeng 使被 hook 的函数仍呈现 `[native code]` 并过滤 console 对象参数、原生 UA 配置控制 User-Agent，三者叠加生效且互不重叠

#### Scenario: Puppeteer 专属 UA 插件不再参与

- **WHEN** 检查 Chromium 与 Firefox 的浏览器启动装配
- **THEN** MUST NOT 出现 `puppeteer-extra-plugin-anonymize-ua`；User-Agent SHALL 来自 Playwright context 配置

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

### Requirement: 浏览器可执行文件解析与下载

系统 SHALL 通过 `getAnyAvailablePuppeteerExecutable()` 按固定优先级查找可用 Chromium 浏览器。Windows 上 SHALL 依次尝试以下五级，任一命中即（默认）落盘记录并返回：

1. **运行时目录**：上次使用且仍可用的浏览器记录 → 期望版本（`EXPECT_CHROMIUM_BUILD_ID`）的 Chrome for Testing 缓存。
2. **已验证浏览器**：Google Chrome ≥ 144.0.7559.133、Microsoft Edge ≥ 144.0.3719.93、Opera ≥ 127.0.5778.14、Yandex Browser ≥ 25.12.3.1126，经其标准安装路径或注册表登记路径解析。
3. **`find-chrome-bin`**：仅 Google Chrome，主版本满足 `min = EXPECT_CHROMIUM_BUILD_ID 主版本 + 1`。
4. **降级可用浏览器**：360 安全浏览器 ≥ 16.1.2552.64、360 极速浏览器 X ≥ 23.1.1187.64、夸克 ≥ 6.4.0.728，经其标准安装路径或注册表登记路径解析；命中 MUST 标记为降级可用。
5. **浏览器助手**：以上全部落空时返回 `null`，由调用方拉起浏览器助手。

`find-chrome-bin` SHALL 只作为第三级兜底，其内部候选顺序 MUST NOT 决定应用的整体浏览器选择；第二级与第四级的用户级优先由应用自身的候选路径顺序保证。

macOS / Linux 上 SHALL 保持既有顺序：上次记录 → 期望版本缓存 → `find-chrome-bin`。

版本比较 SHALL 按点分数字逐段比较（缺失段按 `0` 处理），候选版本低于门槛 MUST 视为不命中。已验证与降级清单中同一浏览器的判定门槛以**产品版本**为准，MUST NOT 用对应 Chromium 版本替代比较。单级查找失败 MUST NOT 中止后续级别。

当期望版本未缓存时，`checkAndDownloadPuppeteerExecutable()` MUST 在用户确认后先 `uninstall` 残留再从国内镜像 `registry.npmmirror.com` 下载，并透传下载进度回调。Chrome for Testing 的安装、卸载与路径计算 SHALL 继续由现有 `@puppeteer/browsers` 提供；本变更 MUST NOT 替换或移除该下载器，它 MUST NOT 参与浏览器启动。上次浏览器记录 MUST 以五行纯文本（executablePath、browser、CONFIG_VERSION、engine、compatibility）保存；读取时校验文件与路径存在、记录版本不低于 `3`、引擎为 `chromium`，否则删除记录返回 `null`。记录中的路径不存在时 MUST 删除记录并继续后续级别，MUST NOT 直接返回失效路径。

#### Scenario: 按优先级解析浏览器

- **WHEN** 调用 `getAnyAvailablePuppeteerExecutable()` 且未设 `ignoreCached`
- **THEN** 依次尝试运行时目录（记录 → 期望版本缓存）、已验证清单、`find-chrome-bin`、降级清单，任一命中即返回 `BrowserInfo`
- **AND** 全不命中则移除记录并返回 `null`，由调用方拉起浏览器助手

#### Scenario: 运行时目录命中

- **WHEN** 上次浏览器记录存在、路径有效且记录版本不低于 `3`
- **THEN** 系统 SHALL 直接返回该记录，不再探测系统浏览器

#### Scenario: 已验证清单命中

- **WHEN** 运行时目录没有可用浏览器，而系统安装了 Edge 144.0.3719.93 或更高版本
- **THEN** 系统 SHALL 在 `find-chrome-bin` 之前返回该 Edge
- **AND** 记录中的兼容等级 SHALL 为已验证

#### Scenario: 已验证清单版本恰好等于门槛

- **WHEN** 某已验证浏览器的产品版本恰好等于门槛版本
- **THEN** 系统 SHALL 视为可用（门槛为「等于或高于」）

#### Scenario: 版本低于门槛被跳过

- **WHEN** 系统只安装了低于门槛的 Chrome / Edge / Opera / Yandex
- **THEN** 系统 MUST 跳过这些候选并继续后续级别

#### Scenario: find-chrome-bin 兜底

- **WHEN** 运行时目录与已验证清单均未命中，而 `find-chrome-bin` 找到满足主版本要求的 Google Chrome
- **THEN** 系统 SHALL 返回该 Chrome 并落盘记录

#### Scenario: 命中降级清单

- **WHEN** 前三级均未命中，而系统安装了 360 安全浏览器 16.1.2552.64 或更高版本
- **THEN** 系统 SHALL 返回该浏览器
- **AND** 记录与界面中的兼容等级 MUST 为降级可用
- **AND** 系统 SHALL 提示内核版本低于推荐值

#### Scenario: 全部落空

- **WHEN** 五个级别均未命中
- **THEN** 系统 SHALL 移除失效记录并返回 `null`，由调用方拉起浏览器助手

#### Scenario: 下载期望版本 Chrome for Testing

- **WHEN** 期望版本未缓存且用户确认继续下载
- **THEN** 先 `uninstall` 再从 `https://registry.npmmirror.com/-/binary/chrome-for-testing` `install` 期望 `buildId`，下载进度经回调透传；用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`

#### Scenario: 下载子进程回传进度与看门狗

- **WHEN** `downloadDependenciesForInit()` 在独立 Electron 进程中运行并经 fd 3 管道回传消息
- **THEN** 节流（500ms）回传 `PUPPETEER_DOWNLOAD_PROGRESS`，进度停滞超过 10 秒看门狗 reject `PROGRESS_NOT_CHANGED_TOO_LONG`；成功则 `app.exit()`，失败回传错误并以退出码 `80` 退出

### Requirement: 依赖补丁（find-chrome-bin 与 anonymize-ua）

系统 SHALL 通过 `pnpm.patchedDependencies` 只保留 `find-chrome-bin@2.0.4` 补丁：把 `findChromeBinaryOnWin32` 的遍历从 `forEach` 改为 `for...of` 并在首个可访问路径 `break`，使查找优先选用候选前缀顺序中第一个（`LOCALAPPDATA`，即用户级安装）的 Chrome。

`puppeteer-extra-plugin-anonymize-ua` 及其补丁 SHALL 退役：Playwright 流程不再使用该插件，User-Agent 由原生 context 配置控制。

#### Scenario: 优先选用用户级安装的 Chrome

- **WHEN** 系统存在多个可访问的 Chrome 安装路径
- **THEN** 打补丁后的 `for...of` 在候选前缀顺序（`LOCALAPPDATA` 打头）的第一个可访问路径处 `break`，返回用户级安装而非最后一个匹配

#### Scenario: anonymize-ua 补丁不再存在

- **WHEN** 检查 `pnpm.patchedDependencies` 与依赖树
- **THEN** MUST NOT 出现 `puppeteer-extra-plugin-anonymize-ua` 或其补丁；Chromium/Firefox 的 UA 均由 Playwright context 配置提供

#### Scenario: 已存在页面也被改写 UA

- **WHEN** 浏览器启动时已存在初始页面
- **THEN** Playwright context 的 `userAgent` 配置 SHALL 对该页面及后续新页面一致生效
- **AND** MUST NOT 依赖 `puppeteer-extra-plugin-anonymize-ua` 的 `onBrowser` 补丁路径

### Requirement: Playwright 浏览器基座（登录路径正式引擎）

系统 SHALL 提供正式的 Playwright 浏览器基座，作为**所有生产浏览器流程的唯一引擎**：登录、站点注入、已读不回提醒与自动开聊核心。Puppeteer 基座 SHALL 在自动开聊迁移完成后退役，仓库 MUST NOT 再保留 Puppeteer 运行时依赖或 `PUPPETEER_EXECUTABLE_PATH` 约定。

基座 SHALL 按浏览器分流装配反检测：
- **Chromium** SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，并叠加 laodeng（`addInitScript`）。
- **Firefox** SHALL 使用**原生 `playwright.firefox` 引擎**（不引入 stealth 的 Chromium 专属启动参数与 evasion），叠加 laodeng（`addInitScript`）与一套**自研 evasion**（至少含 `navigator.webdriver` 隐藏）。

自动开聊核心 SHALL 固定使用 Chromium；Firefox/WebKit 的引擎选择 MUST NOT 影响自动开聊。基座 SHALL 复用统一的页面工具（导航拦截 / localStorage 注入 / 等待页面 / cookie 字段补齐），并 SHALL 提供**可重复运行的跨浏览器反检测自检**。

#### Scenario: Chromium 经 stealth 通过反检测自检

- **WHEN** 以 Chromium 启动基座并打开页面
- **THEN** `navigator.webdriver` 未暴露
- **AND** 原生函数 `toString` 无自动化痕迹泄漏（laodeng 生效）

#### Scenario: Firefox 经原生引擎 + 自研 evasion 通过反检测自检

- **WHEN** 以 Firefox 启动基座并打开页面
- **THEN** 不注入 Chromium 专属启动参数（不产生多余窗口）
- **AND** `navigator.webdriver` 未暴露、laodeng 生效

#### Scenario: 自动开聊复用同一基座

- **WHEN** 自动开聊 worker 启动浏览器
- **THEN** 它 SHALL 经该 Playwright 基座的 Chromium 分支启动，显式传入 `executablePath`
- **AND** MUST NOT 调用 `initPuppeteer()`、`puppeteer.launch` 或依赖 `PUPPETEER_EXECUTABLE_PATH`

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

- **WHEN** 检查该 flow 与自动开聊核心的依赖和实现
- **THEN** 两者 SHALL 无 `initPuppeteer` / `puppeteer.launch` / `puppeteer` 类型引用
- **AND** 仓库 MUST NOT 保留 `puppeteer` 运行时依赖、`utils/puppeteer/` 或 `PUPPETEER_EXECUTABLE_PATH` 约定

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

### Requirement: Windows 浏览器候选路径与版本探测

系统 SHALL 在 Windows 上为已验证与降级清单中的 Chromium 浏览器维护候选路径集合，并从中解析可用可执行文件。候选集合 MUST 同时覆盖：

- 用户级安装位置（`%LOCALAPPDATA%` / `%APPDATA%` 下的标准安装目录）；
- 系统级安装位置（`%ProgramFiles%` 与 `%ProgramFiles(x86)%` 下的标准安装目录）；
- Windows 注册表 `App Paths` 中登记的路径（`HKLM` 与 `HKCU`，含 32/64 位视图）。

候选路径 MUST 完全由上述环境变量与标准子目录推导，MUST NOT 写死用户名、盘符或开发者机器路径。同一浏览器存在多个可访问候选时，用户级安装 MUST 优先于系统级安装；同种浏览器只取第一个命中项。

版本 SHALL 从可执行文件的产品版本资源读取，MUST NOT 启动浏览器进程来获取版本。一次查找 SHALL 以一次批量读取取回全部候选的版本。产品版本不可读、为空或不是点分数字时，该候选 MUST 视为不可用并继续检查下一候选；单个候选的版本读取失败 MUST NOT 终止整次查找。

#### Scenario: 用户级安装优先

- **WHEN** 同一浏览器的用户级安装与系统级安装同时存在且都满足版本门槛
- **THEN** 系统 SHALL 选择用户级安装的可执行文件

#### Scenario: 注册表登记路径被纳入

- **WHEN** 某浏览器安装在非标准目录，但其 `App Paths` 注册表项登记了可执行文件路径
- **THEN** 系统 SHALL 把该路径纳入候选并参与版本判定

#### Scenario: 版本不可读的候选被跳过

- **WHEN** 某候选可执行文件存在，但产品版本资源缺失或无法解析
- **THEN** 系统 MUST 跳过该候选并继续检查其它候选
- **AND** MUST NOT 因该候选中止整次查找

#### Scenario: 候选路径不写死用户名

- **WHEN** 以不同的 `LOCALAPPDATA` / `APPDATA` / `ProgramFiles` 根目录重建登记表
- **THEN** 所有用户级路径 MUST 从对应环境变量开始，所有系统级路径 MUST 从 `ProgramFiles` / `ProgramFiles(x86)` 开始

#### Scenario: 探测不启动浏览器

- **WHEN** 执行 Windows 浏览器查找
- **THEN** 系统 MUST NOT 为读取版本而启动任何浏览器进程

### Requirement: 360 安全浏览器的端口 CDP 回退

Chromium 可执行文件若拒绝 Playwright 的 `--remote-debugging-pipe`（典型为 360 安全浏览器的启动器），基座 SHALL 以 `--remote-debugging-port` + 临时 `user-data-dir` 启动它，轮询 `/json/version` 后通过 `connectOverCDP` 连接。回退 SHALL 只对 `360se.exe` / `360se6.exe` 生效，MUST NOT 改变其它 Chromium 浏览器的 pipe 启动。启动或连接失败 MUST 视为浏览器启动失败，并清理子进程与临时目录。

#### Scenario: 360 安全浏览器通过端口连接

- **WHEN** 可执行文件为 `360se.exe` 或 `360se6.exe`
- **THEN** 基座 SHALL 以端口 CDP 启动并成功打开测试页面
- **AND** 页面中的 `navigator.webdriver` MUST 未暴露

#### Scenario: 其它 Chromium 仍走 pipe

- **WHEN** 可执行文件为 Chrome / Edge / Opera / Yandex / 360 极速浏览器 X / 夸克
- **THEN** 基座 SHALL 继续使用 Playwright 默认的 pipe 启动
- **AND** MUST NOT 为它们创建端口回退的临时 profile

### Requirement: 浏览器助手的检测结果与降级提示

浏览器助手 SHALL 展示自动检测的结果，至少包含浏览器显示名、产品版本与兼容等级。自动检测命中降级清单时，界面 MUST 明确提示「该浏览器内核版本低于推荐值，部分功能可能不正常」，并允许用户继续使用或改选其它 Chromium 浏览器。

助手 MUST 只提供 Chromium 分辨率；MUST NOT 提供 Firefox / WebKit 引擎选择、引擎下载入口或引擎偏好。FAQ SHALL 明确说明本程序仅支持 Chromium 内核浏览器，Firefox / WebKit / Safari 等非 Chromium 浏览器不支持。

#### Scenario: 展示已验证浏览器

- **WHEN** 自动检测命中已验证清单中的 Chrome / Edge / Opera / Yandex
- **THEN** 助手 SHALL 展示其名称与版本
- **AND** MUST NOT 显示降级警告

#### Scenario: 展示降级浏览器并警告

- **WHEN** 自动检测只命中 360 安全浏览器 / 360 极速浏览器 X / 夸克
- **THEN** 助手 SHALL 展示其名称与版本
- **AND** MUST 显示内核版本偏低的警告，并允许用户继续或改选其它 Chromium 浏览器

#### Scenario: 说明仅支持 Chromium

- **WHEN** 用户查看助手 FAQ
- **THEN** 系统 SHALL 明确说明 Firefox / WebKit / Safari 等非 Chromium 浏览器不支持
- **AND** MUST NOT 提供这些引擎的下载或选择入口
