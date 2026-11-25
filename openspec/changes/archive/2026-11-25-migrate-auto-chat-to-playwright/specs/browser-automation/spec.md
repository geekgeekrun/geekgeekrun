## MODIFIED Requirements

### Requirement: 分层反检测手段

系统 SHALL 以互不重叠的层次叠加方式规避反爬检测：Playwright Chromium 流程 SHALL 经 `playwright-extra` 装配 `puppeteer-extra-plugin-stealth`，以黑盒方式抹平浏览器指纹（如 `navigator.webdriver`、`chrome` 对象、plugins/languages）；自研 laodeng（Playwright 适配器）负责函数源码可探测性与 `console` 探测；Firefox 流程 MUST NOT 套用 Chromium 专属 stealth 参数，SHALL 使用原生引擎 + laodeng + 自研 evasion。User-Agent SHALL 由 Playwright 原生 `newContext({ userAgent })` 控制，MUST NOT 依赖 `puppeteer-extra-plugin-anonymize-ua`。

#### Scenario: 三层职责分工

- **WHEN** 页面在 zhipin.com 上运行并可能遭遇指纹 / 源码 / UA 三类探测
- **THEN** Stealth 抹平 `navigator` 等指纹、laodeng 使被 hook 的函数仍呈现 `[native code]` 并过滤 console 对象参数、原生 UA 配置控制 User-Agent，三者叠加生效且互不重叠

#### Scenario: Puppeteer 专属 UA 插件不再参与

- **WHEN** 检查 Chromium 与 Firefox 的浏览器启动装配
- **THEN** MUST NOT 出现 `puppeteer-extra-plugin-anonymize-ua`；User-Agent SHALL 来自 Playwright context 配置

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

## REMOVED Requirements

### Requirement: puppeteer-extra 插件栈装配（initPuppeteer）

**Reason**: 自动开聊核心迁移到 Playwright 后，仓库不再有 `initPuppeteer()` 的生产消费方；继续保留会让两套插件装配与两套浏览器生命周期并存。

**Migration**: 使用 `initBrowser()`（Playwright 基座）启动浏览器；Chromium 仍经 `playwright-extra` 复用 `puppeteer-extra-plugin-stealth`，laodeng 使用 Playwright 适配器，User-Agent 改用原生 context 配置。旧 `initPuppeteer` 导出与 mock 验证脚本同步删除。

### Requirement: 页面级工具 block-navigation / local-storage / wait

**Reason**: `packages/utils/puppeteer/` 的三个页面工具只有自动开聊核心仍在消费；迁移后应统一使用 `packages/utils/playwright/` 的等价实现。

**Migration**: 调用方改用 `packages/utils/playwright/{block-navigation,local-storage,wait}.mjs`；`packages/utils/puppeteer/` 目录与对应测试删除。
