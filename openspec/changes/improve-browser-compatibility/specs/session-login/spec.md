## MODIFIED Requirements

### Requirement: BOSS 登录助手窗口与子进程编排

系统 SHALL 通过 CookieAssistant 窗口编排登录：`createCookieAssistantWindow()` MUST 建立一个 960×720、可缩放、自动隐藏菜单栏的窗口（`frame: true`、`autoHideMenuBar: true`、`resizable: true`）并注册 `launch-bosszhipin-login-page-with-preload-extension` 与 `kill-bosszhipin-login-page-with-preload-extension` 两个 IPC 监听。启动登录前，系统 SHALL 先解决浏览器启动规格（引擎 + 可执行文件），解析顺序遵循 `browser-automation` 的五级优先级；若无可用浏览器则 MUST 拉起 BrowserAssistant 自动查找（当选定引擎缺少自管构建时，助手 SHALL 提供下载入口），仍无则提示错误并中止。登录子进程 SHALL 以 `--mode=launchBossZhipinLoginPageWithPreloadExtension` 派生，`stdio` 第 4 位（fd 3）MUST 为 `'pipe'` 作为采集结果回传通道。子进程 SHALL 经运行时目录中的浏览器记录读取同一启动规格（引擎 + 可执行文件路径）；MUST NOT 仅依赖环境变量传递浏览器路径。

自本变更起，该助手 SHALL 同时可作为**独立模式**启动（无主窗口、无父窗口），并可由任务进程经守护进程的界面请求唤起（见 `standalone-ui-modes`）。窗口尺寸与属性、fd-3 采集回传、Promise 决议语义均不变；任务进程 MUST NOT 再在自身进程内创建该窗口。

#### Scenario: 采集结果经 fd-3 转发渲染层

- **WHEN** 登录子进程在 fd-3 上发出 `BOSS_ZHIPIN_COOKIE_COLLECTED` 消息
- **THEN** 主进程 SHALL 用 `JSONStream.parse()` 消费该消息并 `webContents.send` 转发给渲染层
- **AND** 子进程退出时主进程 SHALL 向渲染层发送 `BOSS_ZHIPIN_LOGIN_PAGE_CLOSED`

#### Scenario: 窗口关闭清理子进程与监听

- **WHEN** CookieAssistant 窗口被关闭
- **THEN** 系统 SHALL 连带杀掉登录子进程并注销其注册的两个 IPC 监听

#### Scenario: 登录助手入口以 Promise 决议成败

- **WHEN** `loginWithCookieAssistant()` 打开窗口并等待渲染层 `cookie-saved` 确认
- **THEN** 收到确认且窗口关闭时 SHALL `resolve(true)`
- **AND** 未确认即关闭时 SHALL `reject(new Error('USER_CANCELLED_LOGIN'))`

#### Scenario: 任务需要登录时经界面请求唤起

- **WHEN** 任务进程检测到 cookie 失效、需要用户重新登录
- **THEN** 系统 SHALL 经守护进程派生独立的 cookie 助手进程，任务进程自身 MUST NOT 创建窗口
- **AND** 用户完成登录后，任务 SHALL 取得结果并继续运行

#### Scenario: 子进程读取同一启动规格

- **WHEN** 登录子进程开始执行，且运行时记录中的引擎为 Firefox
- **THEN** 子进程 SHALL 以 Firefox 引擎启动登录浏览器
- **AND** MUST NOT 因缺少环境变量而退回 Chromium

### Requirement: 凭据消费——向真实浏览器注入

`launchBossSite()`（`--mode=launchBossSite`）SHALL 把存好的会话状态注入真实浏览器，且 SHALL **仅**使用 Playwright 基座（`initBrowser`），不再经由 Puppeteer（该 flow 内 Puppeteer 用法移除、无回退）。

流程 SHALL 为：先 `ensureEditThisCookie()`，再 `readStorageFile` 读出 `boss-cookies.json` 与 `boss-local-storage.json`。浏览器 SHALL 以启动规格（引擎 + 可执行文件）供给：引擎取自用户选择，可执行文件经 `getLastUsedAndAvailableBrowser()` 解析；缺失时经浏览器助手 `autoFind` 补齐，仍无则报错退出。所选引擎为 Firefox / WebKit 时，可执行文件 SHALL 为 Playwright 自管构建，MUST NOT 使用系统 Firefox 或系统 Safari。MUST NOT 依赖 `PUPPETEER_EXECUTABLE_PATH` 环境变量——Playwright 不读该变量。EditThisCookie SHALL 经基座的扩展预加载能力装载（见 `browser-automation` 的「Chromium 扩展预加载」requirement），且仅在 Chromium 引擎下生效。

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

- **WHEN** 运行时记录与浏览器助手 `autoFind` 均未取得可用浏览器，且选定引擎的自管构建也未安装
- **THEN** 系统 SHALL 弹出「未找到可用的浏览器」提示并以非零码退出
- **AND** MUST NOT 静默改用 Chromium

#### Scenario: 选定 Firefox 时使用自管构建

- **WHEN** 用户选定的引擎为 Firefox，且 Playwright 自管 Firefox 已安装
- **THEN** 系统 SHALL 以该自管构建启动站点注入浏览器
- **AND** MUST NOT 使用系统安装的 Firefox

#### Scenario: 页面清零后子进程收尾

- **WHEN** 用户关闭站点注入窗口的最后一个页面
- **THEN** 系统 SHALL 关闭 Playwright 上下文（不再依赖 `browser.process().kill()`，Playwright 不暴露该句柄）
- **AND** SHALL 照旧向父进程写 `SUB_PROCESS_OF_OPEN_BOSS_SITE_CAN_BE_KILLED` 后退出，不留孤儿进程
