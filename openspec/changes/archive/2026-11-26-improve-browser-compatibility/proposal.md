## Why

应用在 Windows 上只能发现「上次记录 → Chrome for Testing 缓存 → find-chrome-bin（仅 Google Chrome）」三条路。用户实际安装的 Edge、Opera、Yandex、360、夸克都发现不了，只能被弹窗要求手动指定；低版本 Chromium 也没有风险提示。

曾评估用 Playwright 支持 Firefox/WebKit，但 Playwright **无法驱动用户自己安装的 Firefox**（官方构建缺少 Juggler，必须使用 Playwright 自管构建），也不支持系统 Safari；自管浏览器又需要额外下载与维护。因此本变更明确**收窄为仅 Chromium**：把 Windows 的浏览器查找与兼容等级做扎实，不再承诺 Firefox/WebKit。

## What Changes

### 一、Windows 浏览器查找优先级

把 `getAnyAvailablePuppeteerExecutable()` 从三级扩展为五级，命中即返回并落盘：

1. **运行时目录（`~/.geekgeekrun`）**：上次使用的浏览器记录（文件仍存在且记录版本有效）→ 程序自管的 Chrome for Testing 缓存。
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

版本号从可执行文件的 PE 版本资源读取（一次批量调用取回全部候选路径的版本），不执行浏览器。记录文件升级为 `CONFIG_VERSION = 3`，增加引擎（固定为 `chromium`）与兼容等级字段；旧记录因版本校验自动失效并重新探测。

**360 安全浏览器的端口回退**：它的根执行文件是启动器，Playwright 默认的 `--remote-debugging-pipe` 启动会超时；基座对它改用 `--remote-debugging-port` 启动并通过 `connectOverCDP` 驱动。其它 Chromium 浏览器仍走 pipe。

### 二、浏览器助手的检测结果与降级提示

浏览器助手在自动检测后展示：浏览器显示名、产品版本与兼容等级。命中降级清单时显示「内核版本低于推荐值，部分功能可能不正常」，允许继续使用或改选其它 Chromium 浏览器。FAQ 明确说明本程序**仅支持 Chromium 内核浏览器**，Firefox/WebKit/Safari 等非 Chromium 浏览器不支持。

### 非目标

- 不支持 Firefox、WebKit、Safari 等非 Chromium 引擎；不提供 Playwright 自管浏览器下载。
- 不引入浏览器引擎偏好或按引擎分叉的 flow 启动逻辑；登录、逛站、催单与自动开聊继续使用 Chromium。
- 不改变 macOS/Linux 的现有查找路径（本次 Windows 专项优化；两平台仍保留记录/缓存/`find-chrome-bin`）。
- 不替换或移除现有 `@puppeteer/browsers` 下载器；它只负责 Chrome for Testing 的下载与路径计算，不参与浏览器启动。

## Capabilities

### New Capabilities

（无新增能力；浏览器供给属于既有 `browser-automation`。）

### Modified Capabilities

- `browser-automation`：改写「浏览器可执行文件解析与下载」为五级 Chromium 优先级并加入版本门槛与降级标记；新增「Windows 浏览器候选路径与版本探测」与「浏览器助手的检测结果与降级提示」。

## Impact

- **代码**：`packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/`（查找/记录）、`packages/ui/src/main/features/browserAssistant/`、`packages/ui/src/renderer/src/page/BrowserAssistant` 与 `BrowserAutoFind`、以及登录/逛站/催单 flow 的浏览器解析入口。
- **配置/数据**：`last-used-browser-record` 升级为 5 行（路径、显示名、记录版本、引擎、兼容等级），引擎固定 `chromium`；旧记录自动失效重查。
- **兼容性**：未配置新浏览器的用户行为不变；记录 v2 一次性失效后自动重查。
