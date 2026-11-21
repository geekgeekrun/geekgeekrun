## ADDED Requirements

### Requirement: Windows 浏览器候选路径与版本探测

系统 SHALL 在 Windows 上为已验证与降级清单中的浏览器维护候选路径集合，并从中解析可用可执行文件。候选集合 MUST 同时覆盖：

- 用户级安装位置（`%LOCALAPPDATA%` / `%APPDATA%` 下的标准安装目录）；
- 系统级安装位置（`%ProgramFiles%` 与 `%ProgramFiles(x86)%` 下的标准安装目录）；
- Windows 注册表 `App Paths` 中登记的路径（`HKLM` 与 `HKCU`，含 32/64 位视图）。

同一浏览器存在多个可访问候选时，用户级安装 MUST 优先于系统级安装；同种浏览器只取第一个命中项，MUST NOT 因存在多个安装而报错。

版本 SHALL 从可执行文件的产品版本资源读取，MUST NOT 启动浏览器进程来获取版本。一次查找 SHALL 以一次批量读取取回全部候选的版本，MUST NOT 为每个候选单独拉起一个解释器。产品版本不可读、为空或不是点分数字时，该候选 MUST 视为不可用并继续检查下一候选；单个候选的版本读取失败 MUST NOT 终止整次查找。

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

#### Scenario: 探测不启动浏览器

- **WHEN** 执行 Windows 浏览器查找
- **THEN** 系统 MUST NOT 为读取版本而启动任何浏览器进程

### Requirement: Playwright 自管浏览器供给（Firefox / WebKit）

Playwright 的 Firefox 与 WebKit 引擎 SHALL 使用 **Playwright 自带构建**，MUST NOT 使用系统安装的 Firefox 或系统 Safari：系统 Firefox 缺少 Playwright 所需的 juggler 自动化层，无法被驱动；Playwright 不支持驱动品牌版 Safari。

自管浏览器 SHALL 安装到运行时目录下的 `browser/playwright`，并通过 `PLAYWRIGHT_BROWSERS_PATH` 让主进程与所有派生子进程看到同一位置。安装包 MUST NOT 随包分发这些浏览器。

该供给 SHALL 与现有 Chromium 下载器并存：Chromium 的 Chrome for Testing 安装与路径计算保持不变，仍由 `@puppeteer/browsers` 提供；Firefox/WebKit 走独立下载分支，MUST NOT 替换或移除现有下载器。

当用户选定的引擎尚未安装时，系统 SHALL 提供下载入口：下载 MUST 显示进度、允许取消，并在失败后允许重试；下载源 SHALL 默认使用 Playwright 官方下载源，并 SHALL 支持通过 `PLAYWRIGHT_DOWNLOAD_HOST` 指向镜像。下载失败或用户取消时，系统 MUST NOT 静默改用 Chromium，MUST 明确告知用户该引擎不可用。

平台可用性 SHALL 按引擎分别判定：Firefox 在 Windows / macOS / Linux 均可用；WebKit 在 Windows / macOS / Linux 使用 Playwright 自管构建（Windows 上为 WebKitGTK 构建，不等同于真实 Safari）。任一平台不支持的引擎，界面 MUST 禁用并说明原因。

#### Scenario: 选定引擎缺构建时引导下载

- **WHEN** 用户选择 Firefox 或 WebKit，且运行时目录下没有对应构建
- **THEN** 系统 SHALL 提供下载入口并展示进度
- **AND** 下载完成后 SHALL 能直接以该引擎启动

#### Scenario: 取消下载不改用 Chromium

- **WHEN** 用户取消自管浏览器下载
- **THEN** 系统 MUST NOT 静默切换到 Chromium
- **AND** SHALL 保留用户原先的引擎选择或明确提示当前不可用

#### Scenario: 下载失败可重试

- **WHEN** 自管浏览器下载因网络或校验错误失败
- **THEN** 系统 SHALL 展示失败原因并允许重试
- **AND** MUST NOT 留下半安装状态被误判为可用

#### Scenario: 不使用系统 Firefox

- **WHEN** 用户机器上安装了系统 Firefox
- **THEN** 系统 MUST NOT 把系统 Firefox 当作 Playwright 引擎使用
- **AND** 只有 Playwright 自管构建可被 `firefox` 引擎采用

### Requirement: 浏览器助手的检测结果、降级提示与引擎选择

浏览器助手 SHALL 展示自动检测的结果，至少包含浏览器显示名、产品版本与兼容等级。自动检测命中降级清单时，界面 MUST 明确提示「该浏览器内核版本低于推荐值，部分功能可能不正常」，并允许用户继续使用或改选其它浏览器。

浏览器助手 SHALL 提供 Playwright 引擎选择（Chromium / Firefox / WebKit），并对每个引擎展示平台可用性、是否已安装及安装入口。选择非 Chromium 引擎时，界面 SHALL 说明「自动开聊目前仍只支持 Chromium 内核浏览器」。

用户保存配置时，系统 SHALL 以一次原子写入持久化浏览器记录与引擎选择；两者 MUST 保持一致——记录中的引擎与用户选择不符时，读取方 SHALL 以记录中的引擎为准并提示重新配置。

#### Scenario: 展示已验证浏览器

- **WHEN** 自动检测命中已验证清单中的 Chrome / Edge / Opera / Yandex
- **THEN** 助手 SHALL 展示其名称与版本
- **AND** MUST NOT 显示降级警告

#### Scenario: 展示降级浏览器并警告

- **WHEN** 自动检测只命中 360 安全浏览器 / 360 极速浏览器 X / 夸克
- **THEN** 助手 SHALL 展示其名称与版本
- **AND** MUST 显示内核版本偏低的警告，并允许用户继续或改选

#### Scenario: 平台不支持的引擎被禁用

- **WHEN** 当前平台不支持某个 Playwright 引擎
- **THEN** 助手 SHALL 禁用该选项并说明原因

#### Scenario: 选择非 Chromium 引擎时说明自动开聊限制

- **WHEN** 用户在助手中选择 Firefox 或 WebKit
- **THEN** 助手 SHALL 说明自动开聊仍只支持 Chromium 内核浏览器

## MODIFIED Requirements

### Requirement: 浏览器可执行文件解析与下载

系统 SHALL 通过 `getAnyAvailablePuppeteerExecutable()` 按固定优先级查找可用浏览器。Windows 上 SHALL 依次尝试以下五级，任一命中即（默认）落盘记录并返回：

1. **运行时目录**：上次使用且仍可用的浏览器记录 → 期望版本（`EXPECT_CHROMIUM_BUILD_ID`）的 Chrome for Testing 缓存 → 用户选定引擎对应的 Playwright 自管构建（Firefox / WebKit，若已安装）。
2. **已验证浏览器**：Google Chrome ≥ 144.0.7559.133、Microsoft Edge ≥ 144.0.3719.93、Opera ≥ 127.0.5778.14、Yandex Browser ≥ 25.12.3.1126，经其标准安装路径或注册表登记路径解析。
3. **`find-chrome-bin`**：仅 Google Chrome，主版本满足 `min = EXPECT_CHROMIUM_BUILD_ID 主版本 + 1`。
4. **降级可用浏览器**：360 安全浏览器 ≥ 16.1.2552.64、360 极速浏览器 X ≥ 23.1.1187.64、夸克 ≥ 6.4.0.728，经其标准安装路径或注册表登记路径解析；命中 MUST 标记为降级可用。
5. **浏览器助手**：以上全部落空时返回 `null`，由调用方拉起浏览器助手。

macOS / Linux 上 SHALL 保持既有顺序：上次记录 → 期望版本缓存 → `find-chrome-bin`。

版本比较 SHALL 按点分数字逐段比较（缺失段按 `0` 处理），候选版本低于门槛 MUST 视为不命中。已验证与降级清单中同一浏览器的判定门槛以**产品版本**为准，MUST NOT 用对应 Chromium 版本替代比较。单级查找失败 MUST NOT 中止后续级别。

当期望版本未缓存时，`checkAndDownloadPuppeteerExecutable()` MUST 在用户确认后先 `uninstall` 残留再从国内镜像 `registry.npmmirror.com` 下载，并透传下载进度回调。Chrome for Testing 的安装、卸载与路径计算 SHALL 继续由现有 `@puppeteer/browsers` 提供；本变更 MUST NOT 替换或移除该下载器，它 MUST NOT 参与浏览器启动。上次浏览器记录 MUST 以五行纯文本（executablePath、browser、CONFIG_VERSION、engine、compatibility）保存；读取时校验文件与路径存在、记录版本不低于 `3`、引擎属于 `chromium|firefox|webkit`，否则删除记录返回 `null`。记录中的路径不存在时 MUST 删除记录并继续后续级别，MUST NOT 直接返回失效路径。

#### Scenario: 按优先级解析浏览器

- **WHEN** 调用 `getAnyAvailablePuppeteerExecutable()` 且未设 `ignoreCached`
- **THEN** 依次尝试运行时目录（记录 → 期望版本缓存 → 自管引擎构建）、已验证清单、`find-chrome-bin`、降级清单，任一命中即返回 `BrowserInfo`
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

#### Scenario: 引擎偏好影响第一级

- **WHEN** 用户选定的引擎为 Firefox 或 WebKit，且对应 Playwright 自管构建已安装
- **THEN** 系统 SHALL 在第一级返回该自管构建
- **AND** MUST NOT 退化为返回 Chromium 浏览器

#### Scenario: 下载期望版本 Chrome for Testing

- **WHEN** 期望版本未缓存且用户确认继续下载
- **THEN** 先 `uninstall` 再从 `https://registry.npmmirror.com/-/binary/chrome-for-testing` `install` 期望 `buildId`，下载进度经回调透传；用户取消则抛 `USER_CANCEL_DOWNLOAD_PUPPETEER`

#### Scenario: 下载子进程回传进度与看门狗

- **WHEN** `downloadDependenciesForInit()` 在独立 Electron 进程中运行并经 fd 3 管道回传消息
- **THEN** 节流（500ms）回传 `PUPPETEER_DOWNLOAD_PROGRESS`，进度停滞超过 10 秒看门狗 reject `PROGRESS_NOT_CHANGED_TOO_LONG`；成功则 `app.exit()`，失败回传错误并以退出码 `80` 退出

### Requirement: Playwright 浏览器基座（登录路径正式引擎）

系统 SHALL 提供正式的 Playwright 浏览器基座，作为登录、站点注入与已读不回催单流程的默认引擎，并与现有 Puppeteer 基座并存，不改写 Puppeteer 相关 requirement。

基座 SHALL 支持 `chromium`、`firefox`、`webkit` 三种 `browserType`，并按引擎分流装配反检测：

- **Chromium** SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，并叠加 laodeng（`addInitScript`）。
- **Firefox** SHALL 使用**原生 `playwright.firefox` 引擎**（不引入 stealth 的 Chromium 专属启动参数与 evasion），叠加 laodeng（`addInitScript`）与一套**自研 evasion**（至少含 `navigator.webdriver` 隐藏）。
- **WebKit** SHALL 使用**原生 `playwright.webkit` 引擎**，采用与 Firefox 相同的 laodeng 与自研 evasion；MUST NOT 注入 stealth 的 Chromium 专属启动参数。

基座 SHALL 接收调用方传入的引擎：调用方 MUST 使用用户选定的引擎启动，MUST NOT 再硬编码 `chromium`。不支持的 `browserType` MUST 抛出明确错误，MUST NOT 静默回退到 Chromium。扩展预加载只在 Chromium 生效；Firefox / WebKit 下 MUST 忽略而非报错。

基座 SHALL 复用统一的页面工具（导航拦截 / localStorage 注入 / 等待页面 / cookie 字段补齐），并 SHALL 提供**可重复运行的跨浏览器反检测自检**。

#### Scenario: Chromium 经 stealth 通过反检测自检

- **WHEN** 以 Chromium 启动基座并打开页面
- **THEN** `navigator.webdriver` 未暴露
- **AND** 原生函数 `toString` 无自动化痕迹泄漏（laodeng 生效）

#### Scenario: Firefox 经原生引擎 + 自研 evasion 通过反检测自检

- **WHEN** 以 Firefox 启动基座并打开页面
- **THEN** 不注入 Chromium 专属启动参数（不产生多余窗口）
- **AND** `navigator.webdriver` 未暴露、laodeng 生效

#### Scenario: WebKit 经原生引擎 + 自研 evasion 通过反检测自检

- **WHEN** 以 WebKit 启动基座并打开页面
- **THEN** 不注入 Chromium 专属启动参数
- **AND** `navigator.webdriver` 未暴露、laodeng 生效

#### Scenario: 反检测自检作为迁移回归门

- **WHEN** 运行跨浏览器反检测自检
- **THEN** Chromium、Firefox 与 WebKit 均 PASS，作为可重复回归门

#### Scenario: Chromium 复用现有反检测插件

- **WHEN** 以 Chromium 启动基座
- **THEN** 基座 SHALL 经 `playwright-extra` 装配 stealth，并叠加 laodeng 适配器
- **AND** MUST NOT 因迁移到 Playwright 而要求替换这两个插件

#### Scenario: Firefox / WebKit 不套用 stealth

- **WHEN** 以 Firefox 或 WebKit 启动基座
- **THEN** 基座 MUST NOT 装配 stealth 或注入其 Chromium 专属参数
- **AND** 反检测 SHALL 由 laodeng 与自研 evasion 承担

#### Scenario: anonymize-ua 不进入 Playwright 路径

- **WHEN** 以任意 Playwright 引擎启动
- **THEN** 基座 MUST NOT 依赖 `puppeteer-extra-plugin-anonymize-ua`
- **AND** 需要覆盖 UA 时 SHALL 使用原生 `newContext({ userAgent })`

#### Scenario: 调用方使用选定引擎

- **WHEN** 用户选定 Firefox，登录或催单流程启动浏览器
- **THEN** 基座 SHALL 以 `firefox` 启动
- **AND** MUST NOT 以 Chromium 启动

#### Scenario: 不支持的引擎不静默降级

- **WHEN** 调用方传入 `webkit` 之外的未知引擎名
- **THEN** 基座 MUST 抛出明确错误
- **AND** MUST NOT 回退到 Chromium

### Requirement: 依赖补丁（find-chrome-bin 与 anonymize-ua）

系统 SHALL 通过 `pnpm.patchedDependencies` 在安装时自动应用两个与浏览器自动化直接相关的补丁：`find-chrome-bin@2.0.4` 补丁把 `findChromeBinaryOnWin32` 的遍历从 `forEach` 改为 `for...of` 并在首个可访问路径 `break`，使查找优先选用候选前缀顺序中第一个（`LOCALAPPDATA`，即用户级安装）的 Chrome；`puppeteer-extra-plugin-anonymize-ua@2.4.6` 补丁将原 `onPageCreated` 重命名为 `handler` 并新增遍历已存在页面的 `onBrowser` 与转调 `handler` 的新 `onPageCreated`，使插件挂载前就已存在的页面也被改写 UA。

自本变更起，`find-chrome-bin` 只作为**第三级**兜底，其内部候选顺序不再决定应用的整体浏览器选择；第二级与第四级的用户级优先由应用自身的候选路径顺序保证。

#### Scenario: 优先选用用户级安装的 Chrome

- **WHEN** 系统存在多个可访问的 Chrome 安装路径
- **THEN** 打补丁后的 `for...of` 在候选前缀顺序（`LOCALAPPDATA` 打头）的第一个可访问路径处 `break`，返回用户级安装而非最后一个匹配

#### Scenario: 已存在页面也被改写 UA

- **WHEN** anonymize-ua 插件挂载时浏览器已存在页面（如初始页）
- **THEN** 补丁新增的 `onBrowser` 遍历所有已存在页面逐一 `handler`，对其 `stripHeadless`（把 `HeadlessChrome/` 换为 `Chrome/`）后 `setUserAgent`；因 `makeWindows: false` 保留真实平台 token 以与其它指纹保持自洽
