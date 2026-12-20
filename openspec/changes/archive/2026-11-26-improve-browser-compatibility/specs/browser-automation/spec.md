## ADDED Requirements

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

## MODIFIED Requirements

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
