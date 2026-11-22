## Why

浏览器是全部自动化流程的前置条件，但当前供给只有「上次记录 → Chrome for Testing 缓存 → find-chrome-bin（只认官方 Google Chrome）」三条路。Windows 上大量用户装的是 Edge、Opera、Yandex、360、夸克，自动检测一律落空，只能被弹窗要求手动指定路径；即便手动指定，低版本 Chromium 也没有任何风险提示。另一方面，Playwright 基座虽然已写出 Firefox 分支，所有调用方却硬编码 `chromium`，WebKit（Safari 引擎）完全没有入口，用户以为「用了 Playwright 就支持 Safari/Firefox」，实际不可用。

本次变更补齐两件事：**Windows 上到底能发现哪些浏览器、按什么优先级发现**，以及**Playwright 流程到底能跑哪些浏览器引擎、缺的浏览器怎么装**。

## What Changes

### 一、Windows 浏览器查找优先级

把 `getAnyAvailablePuppeteerExecutable()` 从三级扩展为五级，命中即返回并落盘：

1. **运行时目录（`~/.geekgeekrun`）**：上次使用的浏览器记录（文件仍存在且记录版本有效）→ 程序自管的 Chrome for Testing 缓存（`EXPECT_CHROMIUM_BUILD_ID`）→ 程序自管的 Playwright Firefox/WebKit 构建（若已下载）。
2. **已验证浏览器的特定路径**：Google Chrome、Microsoft Edge、Opera、Yandex Browser。要求**产品版本号等于或高于**下表门槛；同种浏览器多个候选路径时按用户级安装优先。
3. **`find-chrome-bin`**：沿用现有行为（仅 Google Chrome，主版本 ≥ `EXPECT_CHROMIUM_BUILD_ID` 主版本 + 1）。
4. **低版本兼容浏览器的特定路径**：360 安全浏览器、360 极速浏览器 X、夸克。要求产品版本等于或高于下表门槛；命中时标记为**降级可用**，界面与记录中明确提示「内核版本低于推荐值，部分功能可能不正常」。
5. **浏览器助手弹窗**：以上全部落空时拉起助手，由用户自动检测或手动指定。

已验证门槛（第 2 级）：

| 浏览器 | 最低产品版本 | 对应 Chromium |
|---|---|---|
| Google Chrome | 144.0.7559.133 | 144.0.7559.133 |
| Microsoft Edge | 144.0.3719.93 | 144.0.3719.93 |
| Opera | 127.0.5778.14 | 143.0.7499.194 |
| Yandex Browser | 25.12.3.1126 | 142.0.7444.1126 |

降级门槛（第 4 级）：

| 浏览器 | 最低产品版本 | 对应 Chromium |
|---|---|---|
| 360 安全浏览器 | 16.1.2552.64 | 132.0.6834.83 |
| 360 极速浏览器 X | 23.1.1187.64 | 132.0.6805.0 |
| 夸克 | 6.4.0.728 | 130.0.6723.44 |

版本号从可执行文件的 PE 版本资源读取（一次批量调用取回全部候选路径的版本），不执行浏览器。记录文件升级到 `CONFIG_VERSION = 3`，增加引擎与兼容等级字段；旧记录因版本校验自动失效并重新探测。

### 二、Playwright 跨引擎（Firefox / WebKit）

- `initBrowser` 增加 `webkit` 分支；`browserType` 从 `'chromium' | 'firefox'` 扩展为 `'chromium' | 'firefox' | 'webkit'`。WebKit 沿用 Firefox 的「原生引擎 + laodeng + 自研 `navigator.webdriver` evasion」路线，不引入 stealth 的 Chromium 专属参数。
- 新增浏览器引擎配置（Playwright 流程生效：登录、手动逛、已读不回催单）。浏览器助手提供引擎选择，并标注各平台可用性与下载状态。
- Playwright 的 Firefox/WebKit **必须使用 Playwright 自带构建**（系统 Firefox 缺少 juggler，无法被 Playwright 驱动；系统 Safari 不被 Playwright 支持）。因此新增**运行时下载**：把 Playwright 自管的 Firefox/WebKit 安装到 `~/.geekgeekrun/browser/playwright`，复用现有下载进度窗口的交互形态，支持取消与失败重试。
- **现有 Chrome for Testing 下载器保持不变**：`@puppeteer/browsers` 只负责二进制的安装、卸载与路径计算，与自动化引擎无关；登录/逛站/催单/自动开聊取到的 Chromium 路径仍由它供给。Playwright 自管浏览器下载是新增分支，MUST NOT 替换该下载器。
- **反检测插件按引擎划边界**：Chromium 继续复用 `puppeteer-extra-plugin-stealth`（经 `playwright-extra`）与 laodeng（经 `playwright.mjs` 适配器）；Firefox/WebKit 只用 laodeng + 自研 evasion，不套用 stealth；`anonymize-ua` 已随自动开聊迁移退役，Playwright 侧用原生 `userAgent`。
- 自动开聊核心已由独立变更 `migrate-auto-chat-to-playwright` 迁到 Playwright 基座，但仍**固定使用 Chromium**（该变更的明确非目标是不支持 Firefox/WebKit）。因此本次跨引擎只覆盖登录、逛站、催单；界面明确告知用户「自动开聊暂只支持 Chromium 内核浏览器」。

### 非目标

- 不驱动系统 Safari 应用、不驱动系统 Firefox（Playwright 不支持）。
- 不把 Chrome for Testing 以外的 Playwright 浏览器随安装包分发（改为首次使用时下载）。
- 不替换或移除现有 `@puppeteer/browsers` 下载器；它只负责下载与路径计算，不参与浏览器启动。
- 不重复处理自动开聊的 Playwright 迁移——已由 `migrate-auto-chat-to-playwright` 完成；本次不改变其「固定 Chromium」的约束。
- 不改变 macOS/Linux 的现有查找路径（本次 Windows 专项优化；两平台仍保留记录/缓存/`find-chrome-bin`）。

## Capabilities

### New Capabilities

（无新增能力；浏览器供给与引擎装配均属于既有 `browser-automation`。）

### Modified Capabilities

- `browser-automation`：改写「浏览器可执行文件解析与下载」为五级优先级并加入版本门槛与降级标记；扩展「Playwright 浏览器基座」支持 WebKit 与引擎选择；新增「浏览器版本探测与候选路径」与「Playwright 自管浏览器供给」两项要求。
- `session-login`：登录与站点注入的浏览器供给由「仅显式 Chromium 可执行文件」改为「引擎 + 可执行文件的启动规格」，并允许回退到已下载的 Playwright 自管浏览器（同步修改原「MUST NOT 回退到 Playwright 自带浏览器下载」的场景）。

## Impact

- **代码**：`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/`（查找/记录/下载）、`packages/ui/src/main/features/browserAssistant/`、`packages/ui/src/renderer/src/page/BrowserAssistant` 与 `BrowserAutoFind`、`packages/launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs`、登录/逛站/催单三个 flow 的启动处、`packages/ui/src/main/flow/LAUNCH_BOSS_SITE` 与 `READ_NO_REPLY_AUTO_REMINDER_MAIN`。
- **依赖/打包**：需要 Playwright CLI 在打包产物中可执行（asar 解包或等价方案），并设置 `PLAYWRIGHT_BROWSERS_PATH` 指向运行时目录；安装包体积不变（浏览器不随包分发）。
- **配置/数据**：`last-used-browser-record` 升级为 5 行（路径、显示名、记录版本、引擎、兼容等级）；新增引擎偏好配置；`~/.geekgeekrun/browser/playwright/` 为新下载目录。
- **兼容性**：旧记录自动失效重查；Chromium 行为保持向后兼容；未选择 Firefox/WebKit 的用户无感知。
