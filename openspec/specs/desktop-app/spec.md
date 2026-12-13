# desktop-app Specification

## Purpose
Electron 桌面外壳本身：主进程按 `--mode` 分发的窗口体系与单例策略、主窗口与应用菜单
的编排、首次启动的条款门槛、自动更新检查、开机自启，以及渲染进程的启动链路、
页面路由映射与它同主进程之间的通信桥。

## Requirements

### Requirement: 主进程窗口体系与桌面模式分发

Electron 主进程 MUST 以 `packages/ui/src/main/index.ts` 为单一入口：先按开关覆写 `console`，再用 `minimist` 解析命令行 `--mode` 并分发到不同角色；对桌面 UI 而言走 `default` 分支，设置进程角色为 `'ui'`，先动态调用 `openSettingWindow()` 创建主窗口并展示启动状态，同时在后台拉起守护进程（见「启动就绪状态与失败重试」）。主进程 MUST 定义 9 个 `BrowserWindow` 工厂（全部位于 `window/` 目录），其中除主窗口外的 8 个均为按需拉起的模态子窗口或置顶辅助窗口，各自持有模块级单例引用并在关闭时置回 `null`。所有窗口 MUST 使用一致的 `webPreferences`（同一 preload、`sandbox: false`），并遵循「开发用 `ELECTRON_RENDERER_URL`、生产用 `file://.../renderer/index.html` + hash」的统一页面加载逻辑。

自本变更起，用户可见的应用实例 SHALL 保持单例，且第二实例 **MUST NOT 丢弃自己的命令行参数**：它 SHALL 把 argv 转发给已在运行的首实例，由首实例据此决定行为（聚焦既有窗口、或按参数打开对应的界面），然后自身以正常退出码退出。

此前第二实例直接退出而不传递任何信息的行为不再满足要求——它使得「用某个 `--mode` 再次启动应用」这一操作无法生效。

#### Scenario: 无参或未知 mode 启动进入桌面 UI

- **WHEN** 主进程以无 `--mode` 参数、或以任何未被专门处理的 `--mode` 值启动
- **THEN** `switch` 落入 `default` 分支，设置 `globalThis.GEEKGEEKRUN_PROCESS_ROLE = 'ui'`，先动态 import 调用 `openSettingWindow()` 创建主窗口并展示启动状态，同时在后台启动守护进程；主窗口出现 MUST NOT 等待守护进程就绪

#### Scenario: 子窗口按需拉起并复用单例

- **WHEN** 某个模态/辅助窗口被其 IPC 或 feature 包装函数触发
- **THEN** 主进程创建对应 `BrowserWindow` 并加载其专属 hash 路由（如 `#/llmConfig`、`#/cookieAssistant`），窗口关闭时把其模块级单例引用置回 `null`

#### Scenario: 第二实例转发参数而非丢弃

- **WHEN** 应用已在运行时，用户以带参数的命令行再次启动它
- **THEN** 首实例 SHALL 收到该 argv 并据此响应，第二实例 SHALL 以正常退出码退出

#### Scenario: 重复启动同一界面不新增进程

- **WHEN** 应用已在运行，用户再次以相同参数启动
- **THEN** 系统 SHALL 聚焦已有窗口，MUST NOT 派生新的应用进程

### Requirement: 设置主窗口编排与应用菜单

`openSettingWindow()` MUST 作为桌面模式的编排中枢，按「抢单实例锁 → 等 `app.whenReady()` → 创建主窗口 → 装配 IPC → 注册全局快捷键 → 启动守护进程并等待就绪（与窗口展示并行，不阻塞窗口出现） → 注册退出清理」的时序执行；抢不到单实例锁时 MUST 立即 `app.exit(0)`。`createMainWindow()` MUST 创建固定 `1280×720`、`minWidth: 1280`、`autoHideMenuBar: true`、初始 `show: false` 的主窗口，并拦截 `window.open` 把站外链接交给系统浏览器（`shell.openExternal` 后 `return { action: 'deny' }`），同时把守护进程的 `worker-to-gui-message` 原样转发给渲染进程。应用菜单 MUST 通过对 `app-menu.ts` 的副作用 import 在模块求值时 `Menu.setApplicationMenu(...)` 装配，模板按平台分为 App（仅 macOS）、Edit、Help 三段，其中 Help 提供「为当前窗口打开调试工具」项（快捷键 `CommandOrControl+Shift+I`）。

#### Scenario: 已有 UI 进程时新实例退出

- **WHEN** 已有一个桌面 UI 进程在运行，用户再次启动
- **THEN** 新进程 `requestSingleInstanceLock()` 失败，立即 `app.exit(0)` 退出以保证桌面端单例

#### Scenario: 主窗口点击站外链接

- **WHEN** 主窗口内触发 `window.open`（站外链接）
- **THEN** `setWindowOpenHandler` 调 `shell.openExternal(details.url)` 用系统浏览器打开，并返回 `{ action: 'deny' }` 阻止新开 Electron 窗口

#### Scenario: 全部窗口关闭后退出应用

- **WHEN** 所有窗口被关闭
- **THEN** 主进程在 `window-all-closed` 中对任意平台一律 `app.quit()`，并调用 `closeDaemonClient` 断开守护连接

### Requirement: 自动更新检查（GitHub Releases 轮询）

主进程 MUST 提供纯查询式的版本检查器 `checkUpdateForUi()`，由 IPC `check-update` 调用后把结果返回渲染进程。该检查器 MUST 请求 GitHub Releases API（带 `Accept: application/vnd.github+json` 与 `X-GitHub-Api-Version: 2022-11-28` 头），取第一个非 draft 且非 prerelease 的 release，将其 `tag_name` 去掉 `ui-v` 前缀作为版本号，并用 `semver.gt` 与当前 `packageJson.version` 比较。命中新版本时 MUST 按平台筛选安装包资产（`win32` 取 `.exe`、`darwin` 取 `.dmg`、`linux` 取 `.deb`）并返回含版本号、release 页 URL、资产下载 URL、资产名与 release note 的对象，否则返回 `null`。此模块 MUST 只报告「有无新版本 + 下载链接」，不下载也不安装（不使用 electron-updater 的 autoUpdater）。

#### Scenario: 存在更高版本 release

- **WHEN** GitHub 上最新正式 release 的版本号高于当前应用版本
- **THEN** `checkUpdateForUi()` 按当前平台挑选安装包资产、返回新版本信息，并上报 `update_found` 埋点（含 `currentVersion` / `newVersion`）

#### Scenario: 无更新或请求失败

- **WHEN** 没有更高版本，或 `fetch` 请求抛出异常
- **THEN** 检查器返回 `null`（无更新），异常时另上报 `check_update_error` 埋点

### Requirement: 首次启动协议门槛与模态窗口惯用法

主进程 MUST 由 `features/first-launch-notice-window.ts` 把守首启协议门槛：以标志文件 `<runtime>/storage/ui-first-launch-notice-flag` 是否存在决定是否需要用户同意协议；用户同意后 MUST 写入标志文件（含 `buildInfo.version`），用户拒绝（关窗且未同意）时调用方 MUST 直接退出应用。

自本变更起，`pre-enter-setting-ui` MUST 在弹出协议窗口前先判定配置向导（见 `onboarding` 能力）：当向导需要展示时，协议步骤由向导内的 iframe 承担，主进程 MUST NOT 再弹出 `#/first-run-readme` 窗口，并 SHALL 打开独立的 OOBE 窗口（以主窗口为 parent）并等待其关闭。Windows/Linux MUST 使用原生 modal；macOS MUST 使用非 modal 子窗口，并通过「父窗口不可聚焦 + 透明点击遮罩」阻止操作，以保证向导窗口有自己的标题栏而不是无标题栏的 sheet。点击父窗口 MUST 将焦点交还向导，MUST NOT 让点击穿透到后方窗口。macOS MUST NOT 使用 `setIgnoreMouseEvents(true)`（会穿透），MUST NOT 对父窗口调用 `setEnabled(false)`，因为 Electron 会用半透明假 sheet 模拟禁用，导致整个窗口变淡。当用户完成向导时正常返回，当用户在首次启动、尚未同意协议时直接关窗则 MUST 退出应用；当向导不需要展示时，保留原有的「协议标志缺失则弹窗」行为。`pre-enter-setting-ui` MUST NOT 再返回 `showOobe` 之类的路由指令，启动页在它返回后统一进入主面板。

`#/first-run-readme` 页面与配置向导的协议步骤 MUST 只做协议正文的宿主：协议正文由独立包 `@geekgeekrun/landing-page` 构建的 `landing-page/page.html#/term-of-use` 经 iframe 呈现，两者自身 MUST NOT 再内置条款正文。外层的同意动作 MUST 通过 `postMessage` 向 iframe 发送 `geekgeekrun:check-agreement`，仅在收到 `geekgeekrun:agreement-result` 且 `ok === true` 后才可视为同意；未收到 `true` 时必须保持当前界面并给出提示。向导的协议步骤同意后 MUST 写入首启协议标志。标志文件也可能由 NSIS 安装器在安装阶段写入（见 `landing-page` 能力），此时向导 MUST 整步跳过协议（而不是展示已同意状态让用户重复确认）。

项目全部模态窗口 MUST 遵循统一惯用法：以 Promise 包裹一次性 IPC 事件（`ipcMain.once`）+ 窗口 `closed` 收尾，成功置 `processDone` 后 `resolve`，否则 `reject`（用户取消）；`login-with-cookie-assistant`、`config-with-browser-assistant`、`open-browser-download-window` 均如此。

自本变更起，该惯用法中的**父窗口与模态属性 SHALL 是可选的**：有父窗口时保持既有模态行为，无父窗口时以独立窗口呈现（见 `standalone-ui-modes`）。Promise 决议语义、一次性 IPC 与 `closed` 收尾均不变。

#### Scenario: 新用户首次启动打开配置向导窗口

- **WHEN** 应用首次启动，配置向导完成标志不存在，且不存在有效 BOSS 登录凭据
- **THEN** `pre-enter-setting-ui` 打开独立的模态 OOBE 窗口并等待其关闭，且不弹出首启协议窗口；主窗口在向导关闭后进入 `#/main-layout`

#### Scenario: 老用户升级后展示一次向导并可跳过

- **WHEN** 配置向导完成标志不存在，但已存在首启协议标志与有效 BOSS 登录凭据
- **THEN** `pre-enter-setting-ui` 仍打开向导窗口；用户在欢迎页点击「暂不配置，直接进入主界面」，在关闭确认框中点「确认」后，主进程写入完成标志并关闭窗口；`pre-enter-setting-ui` 检测到完成标志与协议标志后直接返回，不弹出旧协议窗口或浏览器助手，主窗口直接进入 `#/main-layout`

#### Scenario: 新用户跳过向导后补弹协议窗口

- **WHEN** 配置向导完成标志与首启协议标志都不存在，用户在欢迎页点击「暂不配置，直接进入主界面」并在关闭确认框中点「确认」
- **THEN** 主进程写入完成标志并关闭向导窗口；`pre-enter-setting-ui` 检测到协议标志仍缺失，弹出一次首启协议窗口，用户同意后才进入 `#/main-layout`

#### Scenario: 已完成向导的用户不再被引导

- **WHEN** 配置向导完成标志已存在
- **THEN** `pre-enter-setting-ui` 不打开向导窗口；若协议标志也存在则直接进入设置界面，若协议标志缺失仍按下方旧协议弹窗处理

#### Scenario: 首次启动直接关闭向导且未同意协议

- **WHEN** 向导窗口打开后，用户在未完成向导、也未同意协议的情况下直接关闭窗口
- **THEN** `pre-enter-setting-ui` MUST 退出应用，且不写入协议标志

#### Scenario: 首次启动用户不同意条款

- **WHEN** 向导不需要展示、协议标志缺失，弹出首启必读窗口后用户关闭而未点同意
- **THEN** `waitForUserApproveAgreement()` 以「用户取消」reject，`pre-enter-setting-ui` 捕获后退出应用

#### Scenario: 向导内同意协议写入标志

- **WHEN** 用户在向导协议步骤勾选全部条款并点击「同意并继续」
- **THEN** 写入首启协议标志，向导继续下一步；本次流程中协议步骤不会突然消失，下次打开向导时整步跳过

#### Scenario: 向导内不同意退出

- **WHEN** 用户在向导协议步骤点击「不同意并退出」
- **THEN** 应用退出，且不写入协议标志

#### Scenario: 已确认过条款的后续启动

- **WHEN** 协议标志已存在（应用内同意过，或安装器在安装时已写入），且向导不需要展示
- **THEN** 主进程跳过首启弹窗，直接进入设置界面；若用户从导航重新打开向导，协议步骤不展示

#### Scenario: 条款未全部勾选时点击同意

- **WHEN** 用户在 iframe 中未勾选全部条款，点击外层的「我同意」按钮（或向导的「同意并继续」）
- **THEN** 页面 MUST NOT 视为同意，窗口/步骤保持打开，未勾选条款被高亮并显示提示

#### Scenario: 无父窗口时惯用法仍成立

- **WHEN** 某个遵循该惯用法的窗口在没有主窗口的情况下被创建
- **THEN** 窗口 SHALL 以独立窗口成功创建，其 Promise 决议语义 SHALL 与有父窗口时一致

### Requirement: 桌面集成横切工具

主进程 MUST 提供一组横切桌面集成工具。`overrideConsole.ts` MUST 在 `NODE_ENV === 'development'` 或 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE === '1'` 时把 `console.log/warn/error` 替换为「原样输出 + 追加写文件」的版本，日志落盘到 `~/.geekgeekrun/log/` 下的 `log.log`/`warn.log`/`error.log`，每行带时间戳、级别与 PID 前缀。`commands/index.ts` MUST 导出 `openDevTools(win)`，供 Help 菜单项与开发期主窗口自动开 DevTools 共用。`screenshot.ts` MUST 提供 `pushCurrentPageScreenshot(page)` 把 Puppeteer 页面截为 base64 JPEG 经 `sendToDaemon({ type: 'worker-screenshot' })` 上报。GA 埋点 MUST 分三层实现：`gtag(name, params)` 合并公共参数（`app_version`/`app_build_hash`/`os_info`/时间戳）并把事件名中的 `-` 转 `_`；`Analytics.ts` 作为 GA4 Measurement Protocol 客户端以 `node-machine-id` 的 `machineId()` 为 `client_id`、向 `mp/collect` POST 事件；`GtagPlugin.ts` 作为 tapable 插件把自动开聊核心钩子桥接为埋点事件。

#### Scenario: 启用日志落盘

- **WHEN** 应用以开发模式启动，或环境变量 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE` 为 `'1'`
- **THEN** `console.log/warn/error` 在原样输出的同时把带时间戳与 PID 前缀的行追加写入 `~/.geekgeekrun/log/` 下对应级别的日志文件

#### Scenario: 从菜单为当前窗口打开 DevTools

- **WHEN** 用户在 Help 菜单点击「为当前窗口打开调试工具」或按 `CommandOrControl+Shift+I`
- **THEN** `openDevTools(win)` 对当前聚焦窗口调用 `win.webContents.openDevTools()`

### Requirement: 渲染进程技术栈与启动链路

渲染进程 MUST 以 `index.html` 为静态入口，其 `<head>` 声明 CSP（`default-src 'self'`、`script-src 'self'`、`style-src 'self' 'unsafe-inline'`、`img-src 'self' data:`），`<body>` 仅有 `#app` 挂载点并以 module 方式引入 `/src/main.ts`。`main.ts` MUST 创建 Pinia 实例后以链式 `createApp(App).use(pinia).use(router).use(ElementPlus).mount('#app')` 完成装配，并注册 `toast-message` 全局监听以 `ElMessage` 弹出主进程推来的提示。全局样式（normalize.css、UnoCSS `virtual:uno.css`、element-plus、animate.css 等）MUST 在 `main.ts` 顶部一次性引入。`App.vue` MUST 用 `el-config-provider` 把 element-plus 语言设为简体中文，并以 `<Suspense>` 包裹 `<RouterView />` 为异步路由组件提供统一挂起边界。

#### Scenario: 应用挂载

- **WHEN** 渲染进程加载 `main.ts`
- **THEN** 依次注册 Pinia、vue-router、element-plus（全量）后挂载到 `#app`，并订阅 `toast-message` 以驱动全局 toast

#### Scenario: 主进程推送全局提示

- **WHEN** 主进程任一流程通过 `toast-message` 通道推送提示
- **THEN** 渲染进程调用 element-plus 的 `ElMessage(payload)` 弹出全局消息

### Requirement: 单构建多窗口的路由页面映射

渲染进程 MUST 采用「单渲染进程构建、多 BrowserWindow 复用」架构：所有页面打包进同一 `index.html`，路由用 `createWebHashHistory()` 创建，主进程通过 `loadURL(... + '#/route')` 把不同用途的窗口定位到对应路由。根组件 `BootstrapSplash` MUST 被静态 import 以保证首屏无需等待分包，其余页面 MUST 用动态 `import()` 懒加载。`/main-layout` MUST 是唯一带 `children` 与 `redirect` 的主路由（重定向到「自动开聊」子页），其子路由 MUST 在主壳的 `<RouterView>` 中以 `KeepAlive` 缓存。路由 `afterEach` 守卫 MUST 依据 `to.meta.title` 写入 `document.title`（无 title 回退到应用名），并每次导航连打 `router_path_changed` 与 `page_view` 两个埋点。

#### Scenario: 各专属窗口按 hash 定位页面

- **WHEN** 主进程创建某辅助/配置窗口（如 cookie 助手、LLM 配置）
- **THEN** 该窗口加载同一构建产物但带对应 hash（如 `#/cookieAssistant`、`#/llmConfig`），vue-router 据 hash 渲染对应页面组件

#### Scenario: 导航后刷新标题与埋点

- **WHEN** 路由发生一次导航
- **THEN** `afterEach` 把 `document.title` 设为 `<meta.title> - GeekGeekRun 牛人快跑`（无 title 时回退为应用名），并上报 `router_path_changed` 与 `page_view` 埋点

### Requirement: Pinia 轮询状态与渲染-主进程通信

渲染进程的全局状态 MUST 极简，仅 `store/index.ts` 中两个用 setup 语法定义的轮询型 store：`useUpdateStore` 持有 `availableNewRelease`，创建即查一次并每 900 秒周期刷新（失败静默兜底 `null`）；`useTaskManagerStore` 持有 `runningTasks`，以节流后的任务列表查询每 2 秒轮询一次。两个 store MUST 在工厂函数体内直接副作用式自启轮询（首次 `useXxxStore()` 即开始）。跨组件但不经主进程的事件 MUST 走 `mittBus`（mitt 单例），跨页面共享状态走 Pinia。

渲染进程与主进程之间 SHALL 继续使用 `electron.ipcRenderer` 的三类原语（`invoke` / `send` / `on`）承载**控制面**通信——启动与停止任务、打开助手窗口、检查更新等。

自本变更起，**数据面不再经主进程**：数据库查询 SHALL 由渲染层经客户端 SDK 直接请求守护进程（见 `daemon-service`）。渲染层 MUST 从预加载脚本注入的配置中取得访问端点与令牌，MUST NOT 自行读取锁文件或猜测端口。

#### Scenario: 更新状态轮询驱动主壳提示

- **WHEN** 主壳首次实例化 `useUpdateStore()`
- **THEN** store 立即拉取新版本并每 900 秒刷新，主壳左下角据 `availableNewRelease` 展示「最新版本」与下载/更新按钮

#### Scenario: 运行任务列表节流轮询

- **WHEN** 主壳实例化 `useTaskManagerStore()`
- **THEN** store 以节流后的任务列表查询每 2 秒轮询 `runningTasks`，供 `RunningOverlay`、任务管理列表与两大配置页判断是否有同名任务在跑

#### Scenario: 数据页经 SDK 直连守护进程

- **WHEN** 用户打开开聊记录、职位库、公司库或 BOSS 库页面
- **THEN** 该页 SHALL 经客户端 SDK 向守护进程发起查询，其分页与排序表现 SHALL 与本变更前一致

### Requirement: 开机自启（登录项）

桌面应用 SHALL 允许用户把自身设为系统登录项，并在全局设置中提供开关。守护进程无需改动——它由界面进程拉起，界面自启了它自然随之启动；这也是定时任务能在用户未手动开界面时触发的前提（见 `daemon-lifecycle`「定时任务的调度语义」）。

该能力 SHALL 如实告知自己何时不可用，而不是假装设置成功：

- **未打包运行时 MUST 报告不可用**。登录项注册的是当前可执行文件路径，未打包时那是运行时自带的二进制，注册进去只会在开机拉起一个空壳，既没用又难清理。
- **系统拒绝查询或设置时 MUST 报告不可用**，并带上系统给出的原因（受管设备的策略、权限不足等）。

不可用时，界面上的开关 SHALL 置为禁用并展示不可用原因。

设置后 SHALL 回读系统的实际状态作为返回值与界面显示依据，MUST NOT 回显入参——系统可能拒绝，界面不该显示「已开启」而实际没有。

开关状态 MUST NOT 另存一份到配置文件：系统登录项本身即为唯一事实来源，另存一份只会产生「配置说开着、系统其实没开」的不一致。

#### Scenario: 开发态显式不可用

- **WHEN** 应用未打包运行，用户查询或设置开机自启
- **THEN** 系统 SHALL 报告不可用并给出原因，界面开关 SHALL 禁用，MUST NOT 真的去注册登录项

#### Scenario: 以系统实际状态为准

- **WHEN** 用户打开开关，而系统接受了设置调用却并未真正生效
- **THEN** 回读得到的状态 SHALL 为未开启，界面 SHALL 据此显示未开启

#### Scenario: 系统拒绝设置

- **WHEN** 设置登录项时系统抛出错误（策略限制、权限不足等）
- **THEN** 系统 SHALL 报告不可用并带上该错误原因，MUST NOT 把失败当成功

### Requirement: 渲染层模态框的关闭守卫

渲染进程里的模态框 SHALL 只经用户显式操作关闭：点击遮罩与按 Esc MUST NOT 关闭对话框，
关闭入口只有明确的「取消 / 关闭」按钮或代码里的 `v-model`。用户在框内填写或确认内容时，
误点遮罩或顺手按 Esc 会静默关闭并丢掉已填数据，事后无法恢复。

- 每个 `<el-dialog>` / `<el-drawer>` MUST 显式写 `:close-on-click-modal="false"` 与
  `:close-on-press-escape="false"`；
- 每次 `ElMessageBox.confirm` 等调用 MUST 在选项里写 `closeOnClickModal: false` 与
  `closeOnPressEscape: false`；
- 该约束对新增模态框默认生效；确有产品需求要放开时，MUST 走规范变更记录，不得只在代码里去掉属性。

回归 MUST 由两层守住：静态扫描 `packages/ui/src/main/utils/modal-overlay-close.test.ts` 覆盖
全部对话框模板与 `ElMessageBox` 调用；E2E 至少覆盖一个真实对话框的遮罩点击与按 Esc 不关闭。

#### Scenario: 点击遮罩不关闭对话框

- **WHEN** 用户打开对话框并在其中填写了内容，然后点击对话框外的遮罩
- **THEN** 对话框 SHALL 保持打开
- **AND** 已填写的内容 MUST NOT 被清空或丢弃

#### Scenario: 按 Esc 不关闭对话框

- **WHEN** 对话框打开且用户按下 Esc
- **THEN** 对话框 SHALL 保持打开
- **AND** 已填写的内容 MUST NOT 被清空或丢弃

#### Scenario: 显式按钮正常关闭

- **WHEN** 用户点击对话框的「取消」或「关闭」按钮
- **THEN** 对话框 SHALL 关闭
- **AND** 关闭行为 MUST 只由该显式操作触发

#### Scenario: 新增模态框被静态扫描拦住

- **WHEN** 新增的 dialog / drawer 缺少任一关闭属性，或新增的 MessageBox 调用缺少任一选项
- **THEN** `modal-overlay-close.test.ts` MUST 失败并指出文件与缺失项
- **AND** 不得只靠 code review 发现

### Requirement: 窗口加载渲染页的路径以打包产物布局为准

创建窗口时用于加载渲染页与 preload 脚本的路径，SHALL 以**打包产物的目录布局**
为准，而不是源码的目录层级。

这一条必须显式写下来，因为该类缺陷在开发态**完全不可见**：开发时渲染页经开发服务器
的 URL 加载，只有打包后才走文件路径。构建工具会把主进程代码合并到单一输出目录，
源码原本在哪一层与运行时的 `__dirname` **无关**——按源码层级推算相对路径必然出错。

同类窗口的这些路径 SHALL 保持一致；当某个窗口的实现被移动或拆分到新的源码位置时，
其路径 MUST NOT 随之调整（因为产物布局没有变）。

#### Scenario: 打包产物中窗口能加载到渲染页

- **WHEN** 在打包产物中以任一模式打开任一窗口
- **THEN** 其渲染页 SHALL 成功加载，MUST NOT 出现「文件未找到」

#### Scenario: 同类窗口的路径一致

- **WHEN** 比较各窗口加载渲染页与 preload 的相对路径
- **THEN** 它们 SHALL 一致——出现分歧即意味着其中一部分在打包产物里是坏的

### Requirement: 打包版中的筛选预览与模拟入口

「测试筛选条件」与「用当前配置模拟运行」SHALL 在正式安装包中可见、可用，MUST NOT 因处于打包环境而隐藏或降级。

应用 SHALL 随包分发 mock 预览页的构建产物与一个本地 HTTP 服务，由该服务提供静态页面、`/wapi` 假后端、筛选预览与 AI 验证端点。开发环境使用的 Vite dev server 与正式包的本地服务 MUST 共用同一套请求处理逻辑与职位数据构建逻辑；同一组请求在两种环境下 SHALL 返回等价结果（时间戳、随机端口等易变字段除外）。

本地服务 MUST 只绑定回环地址，并在应用退出时停止。开发环境与正式包 SHALL 按同一顺序取职位数据：`MOCK_JOBS_SOURCE=json` 或 `MOCK_JOBS_JSON_PATH` 强制使用随包/指定 JSON；否则依次尝试守护进程只读快照、本机 `sqlite3` CLI 读取运行时库、随包 `data/jobs.json`。开发态首个数据请求 SHALL 等待一次守护进程快照；正式本地服务 SHALL 在开始监听前先取一次快照，并在运行期间定期刷新。

#### Scenario: 正式包显示两个入口

- **WHEN** 用户运行正式安装包并打开职位筛选配置页
- **THEN** 「测试筛选条件」与「用当前配置模拟运行」SHALL 可见且可点击
- **AND** MUST NOT 依赖 `packages/mock-boss-site` 源码目录存在

#### Scenario: 正式包打开预览

- **WHEN** 用户点击「测试筛选条件」
- **THEN** 应用 SHALL 启动随包分发的本地预览服务并打开预览窗口
- **AND** 预览窗口的尺寸、标题、配置热更新行为 SHALL 与开发环境一致

#### Scenario: 开发与正式响应一致

- **WHEN** 同一组职位、配置与 Prompt 分别请求开发环境的 dev server 与正式包的本地服务
- **THEN** 职位列表、职位详情、`/mock/filter-preview` 与 `/mock/state` 的结果 SHALL 等价
- **AND** AI 验证任务在注入相同模型响应时 SHALL 产生相同的判定结果

#### Scenario: 开发与正式使用同一取数顺序

- **WHEN** 同一环境下同时存在守护进程快照、SQLite CLI 与随包职位数据
- **THEN** 开发环境的 Vite dev server 与正式包的本地服务 SHALL 选择同一数据源
- **AND** 两者返回的职位列表与详情 SHALL 等价

#### Scenario: 无 SQLite CLI 时仍优先用守护进程快照

- **WHEN** 运行环境没有 `sqlite3` CLI
- **THEN** 服务 MUST NOT 直接回退到随包的 62 条初始数据
- **AND** SHALL 优先使用守护进程只读快照

#### Scenario: 守护进程不可达时逐级回退

- **WHEN** 本地预览服务无法从守护进程取得职位快照
- **THEN** 服务 SHALL 先尝试用 `sqlite3` CLI 读取运行时职位库
- **AND** 仍失败时 SHALL 使用随包分发的职位数据继续提供页面
- **AND** MUST NOT 因取数失败而拒绝打开预览

#### Scenario: 应用退出停止本地服务

- **WHEN** 应用退出或崩溃
- **THEN** 本地预览服务与其子进程 SHALL 被停止
- **AND** MUST NOT 遗留监听端口

#### Scenario: 只监听回环地址

- **WHEN** 本地预览服务启动
- **THEN** 它 MUST 只绑定 `127.0.0.1`
- **AND** MUST NOT 接受来自其它主机的连接

### Requirement: 薪酬计薪方式配置与数据页回显

自动开聊配置页的薪资区 SHALL 展示五组计薪方式，每组一个复选框与该方式对应的期望薪资范围：

- 类型 `1` 全职 - 月薪（k / 千元）或 总包（万元）：保留「薪资筛选方式」（月薪/年包）与 `expectSalaryLow` / `expectSalaryHigh`；
- 类型 `2` 兼职 - 按月计薪（元/月）：`expectSalaryMonthYuanLow` / `expectSalaryMonthYuanHigh`；
- 类型 `3` 兼职 - 按周计薪（元/周）：`expectSalaryWeekYuanLow` / `expectSalaryWeekYuanHigh`；
- 类型 `4` 实习 / 兼职 - 按日计薪（元/天）：`expectSalaryDayYuanLow` / `expectSalaryDayYuanHigh`；
- 类型 `5` 兼职 - 按小时计薪（元/时）：`expectSalaryHourYuanLow` / `expectSalaryHourYuanHigh`。

复选框 SHALL 绑定 `expectSalaryTypeList`；默认 MUST 勾选类型 `1`。取消勾选某组时，该组的范围输入 MUST 置灰且不参与运行，但已填数值 MUST 保留，重新勾选后回显。类型 `1` 的「薪资筛选方式」在其复选框未勾选时 MUST 一并置灰。

薪资区五组内容 SHALL 限制在约 `400px` 宽。类型 `1` 的「薪资筛选方式」MUST 独占一行、位于复选框下方且铺满该行，并位于两个范围输入框之前；范围输入框 SHALL 使用「不限」作为占位，中间以 `-` 分隔并等分剩余宽度。类型 `1` 的范围后缀单位 SHALL 显示「千元」或「万元」，MUST NOT 只显示 `k`/`W`。

类型 `1` 选择年包且填写范围时，「薪资范围满足以下条件的职位将会被匹配」及其换算表 MUST 紧跟在类型 `1` 的薪资输入框下方；类型 `1` 未勾选时 MUST 隐藏。换算表 SHALL 以正常字号渲染，MUST NOT 因位于 `el-checkbox-group` 内而继承 `font-size: 0` 导致文字与行高塌陷；表格 SHALL 等分可用宽度，MUST NOT 被压成 0 宽。

表单校验 MUST 要求 `expectSalaryTypeList` 至少包含一项：一个都不勾选时 MUST 在保存或开始运行前报错并阻止继续，MUST NOT 静默保存或运行。薪资区 MUST NOT 再显示「仅支持按月计算薪资的职位；非按月计算薪资职位（例如兼职职位、实习职位）将直接跳过」与「暂不支持按日计算薪资的实习类职位」两处文案。

工作经验下拉中的「在校生」MUST 可选；加载配置时 MUST NOT 自动删除该项。

AI 匹配模式下，这五组配置 SHALL 只作为 Prompt 素材（用于生成 Prompt），MUST NOT 在本地按类型或范围拦截职位；切回字符串/正则模式后恢复本地类型门槛与范围比较。

岗位库、开聊记录、不合适记录与职位快照的薪资列 SHALL 按 `salaryType` 回显：类型 `1` 输出 `xx-xxK` 或 `xx-xxK·N薪`；类型 `2`-`5` 输出 `xx-xx元/<单位>`；类型未知时 MUST 优先显示原始 `salaryDesc`，MUST NOT 一律追加 `k`。

#### Scenario: 默认只勾选全职

- **WHEN** 用户首次打开配置页或旧配置没有 `expectSalaryTypeList`
- **THEN** 薪资区 MUST 勾选类型 `1`，类型 `2`-`5` MUST 未勾选

#### Scenario: 取消勾选后置灰但保留数值

- **WHEN** 用户为类型 `4` 填写 `1000-1200元/天` 后取消勾选该组
- **THEN** 该组输入 MUST 置灰
- **AND** 数值 MUST 保留；重新勾选后 MUST 原样回显

#### Scenario: 类型 1 的筛选方式与单位展示

- **WHEN** 用户查看类型 `1` 组
- **THEN** 「薪资筛选方式」MUST 在复选框下方独占一行
- **AND** 两个范围输入框 MUST 在下一行，占位为「不限」，中间以 `-` 分隔
- **AND** 后缀单位 MUST 显示「千元」或「万元」

#### Scenario: 年包换算表紧随月薪输入框

- **WHEN** 用户勾选类型 `1`、选择总包并填写范围
- **THEN** 换算表 MUST 出现在类型 `1` 的输入框下方
- **AND** MUST NOT 出现在五组计薪方式之外或其它类型组下
- **AND** 表头与数据行 MUST 可见，宽度/行高不得塌陷
- **WHEN** 用户取消勾选类型 `1`
- **THEN** 换算表 MUST 隐藏

#### Scenario: 一个都不勾选无法继续

- **WHEN** 用户取消全部五组计薪方式后点击保存或开始运行
- **THEN** 表单 MUST 显示校验错误并阻止继续
- **AND** MUST NOT 写入配置或启动任务

#### Scenario: 五组同时勾选

- **WHEN** 用户勾选类型 `1`-`5` 并分别填写范围
- **THEN** 保存后的配置 MUST 同时包含五组范围，运行时 MUST 按各自类型比较

#### Scenario: 在校生可选

- **WHEN** 用户展开工作经验下拉
- **THEN** 「在校生」MUST 不再置灰，MUST 可被选中并保存

#### Scenario: 配置页月薪切总包按 12 个月换算

- **WHEN** 类型 `1` 填写 `20-35K` 并把筛选方式切到总包
- **THEN** 两个输入框 MUST 显示 `24` 与 `42`（万元/年）

#### Scenario: 元/月、元/周、元/时数据页回显

- **WHEN** 岗位库、开聊记录、不合适记录、职位快照或薪资历史中的薪资类型为 `2`/`3`/`5`
- **THEN** MUST 按 `元/月`、`元/周`、`元/时` 回显，MUST NOT 追加 `k`

#### Scenario: 类型 2/3/5 范围输入占位

- **WHEN** 用户查看元/月、元/周、元/时范围输入
- **THEN** 两个输入框的占位 MUST 为「不限」

#### Scenario: 日薪职位在岗位库按日薪回显

- **WHEN** 岗位库中某职位 `salaryType=4`、`salaryLow=1000`、`salaryHigh=1200`
- **THEN** 薪资列 MUST 显示 `1000-1200元/天`，MUST NOT 显示 `1000-1200k`

#### Scenario: AI 模式不本地拦截薪资

- **WHEN** 用户切到 AI 匹配模式，且只勾选类型 `1`
- **THEN** 日薪职位 MUST 仍被送给模型
- **AND** MUST NOT 因本地类型门槛被跳过

### Requirement: 模拟运行入口的启动前校验与运行态

「用当前配置模拟运行」在 AI 筛选模式下 SHALL 在启动 worker 之前完成两项交互：先校验可用的大语言模型配置，再提示本次运行会消耗真实模型额度。两项都通过后才启动 worker；用户取消或校验失败时 MUST NOT 启动 worker。

模型配置无效（`llm.json` 为空、缺少可用项或检查调用失败）时，界面 SHALL 弹窗说明并引导用户查看/修正模型配置；用户确认后 SHALL 打开 LLM 配置窗口，但 MUST NOT 在该窗口处理后自动继续本次模拟——用户需要重新点击入口（与「已读不回提醒器」的启动前校验一致）。额度确认 SHALL 同时提供「取消运行」与「我已了解额度会被消耗，请继续运行」，后者为 primary 按钮，且两个按钮之外的遮罩点击与 Esc 关闭 MUST NOT 生效。

字符串/正则筛选模式 MUST NOT 展示模型配置校验或额度确认弹窗。

#### Scenario: AI 模式确认后启动

- **WHEN** 用户以 AI 筛选模式点击「用当前配置模拟运行」，模型配置有效且用户点击「我已了解额度会被消耗，请继续运行」
- **THEN** 系统 SHALL 启动模拟 worker，MUST NOT 自动打开 mock 预览
- **AND** 用户在运行期间通过「测试筛选条件」打开预览时，预览 SHALL 进入只读评估进度形态（左下角容器不拦截点击、整体透明度 75%）

#### Scenario: 用户取消额度确认

- **WHEN** 额度确认弹窗出现后用户点击「取消运行」
- **THEN** 系统 MUST NOT 打开预览，MUST NOT 启动 worker

#### Scenario: 模型配置无效时引导配置

- **WHEN** 用户以 AI 筛选模式点击入口，且 `llm.json` 没有可用配置
- **THEN** 界面 SHALL 提示配置不存在或包含无效项，并提供查看并修正配置的选择
- **AND** 用户确认后 SHALL 打开 LLM 配置窗口
- **AND** MUST NOT 自动继续本次模拟运行

#### Scenario: 配置检查异常

- **WHEN** 检查模型配置时发生非「无可用配置」的异常
- **THEN** 界面 SHALL 提示检查未通过
- **AND** MUST NOT 启动 worker

#### Scenario: 正则模式不弹确认

- **WHEN** 用户以字符串/正则筛选模式点击入口
- **THEN** 系统 MUST NOT 展示模型配置校验或额度确认弹窗
- **AND** SHALL 直接启动模拟运行

### Requirement: 启动就绪状态与失败重试

主窗口 SHALL 在守护进程就绪之前创建并展示启动状态页；启动状态页 MUST 反映真实的守护进程就绪结果，MUST NOT 以固定等待代替。守护进程就绪后 SHALL 路由到主界面，并 MAY 保留一个较短的最短展示时间以避免闪烁；等待超过约定阈值仍未就绪时，SHALL 展示「仍在启动」一类的进度提示。

启动失败时，启动状态页 SHALL 展示可理解的失败原因，并同时提供「重试」与「退出」两个操作。失败原因 MUST 优先来自派生子进程的退出状态或 stderr，其次才是等待超时；失败检测 MUST NOT 必须等满整个就绪上限才能得出结论。「重试」SHALL 重新执行守护进程拉起流程，并 MUST NOT 被用于抑制频繁重拉的节流窗口挡住；清理锁文件时 MUST 只清理本次派生的实例或已确认死亡的陈旧锁，MUST NOT 删除仍存活的实例的锁；若等待期间实例已经就绪，重试 SHALL 直接复用而 MUST NOT 重复派生。系统 MUST NOT 自动无限重试。「退出」SHALL 由用户明确触发并结束应用，MUST NOT 在失败路径上静默退出。

当失败原因是锁文件指向的实例仍存活但不响应时，启动状态页 SHALL 额外提供「强制重启」。该操作 MUST 要求用户二次确认，并在终止前核验锁文件记录的进程身份；只有确认该进程已经退出后，才可删除其锁并重新拉起。身份无法核验、或进程未能在限定时间内退出时，系统 MUST NOT 删除锁、MUST NOT 启动新实例，并 SHALL 保留可理解的失败提示。

独立助手模式、worker 与守护进程自身的启动行为 MUST NOT 因本要求改变；首次启动协议门槛、二次启动转发参数与桌面单例语义 SHALL 保持原样。

#### Scenario: 慢启动时窗口先出现并显示进度

- **WHEN** 守护进程启动耗时超过窗口创建时间，且在阈值内未就绪
- **THEN** 主窗口 SHALL 已显示启动状态页，并在超过阈值后展示「仍在启动」提示，MUST NOT 出现无窗口的空白等待

#### Scenario: 就绪后进入主界面

- **WHEN** 守护进程完成锁文件写入与 `/healthz` 就绪
- **THEN** 启动状态页 SHALL 路由到主界面；若页面展示时间短于最短展示时间，SHALL 延迟到最短时间后再切换

#### Scenario: 启动失败展示原因与操作

- **WHEN** 守护进程在就绪上限内未能启动成功（进程退出或超时）
- **THEN** 启动状态页 SHALL 展示失败原因，并提供「重试」与「退出」，MUST NOT 自动退出应用
- **AND** 若失败原因是实例存活但不响应，SHALL 额外提供「强制重启」

#### Scenario: 点击重试重新拉起

- **WHEN** 用户在失败状态点击「重试」
- **THEN** 系统 SHALL 立即重新执行拉起流程（保留清理陈旧锁），界面回到加载状态；成功后就绪并进入主界面

#### Scenario: 重试不误删仍存活实例的锁

- **WHEN** 用户点击「重试」，且锁文件记录的进程仍然存活
- **THEN** 重试 MUST NOT 删除该锁、MUST NOT 派生出第二个服务实例；若该实例仍然不可用，SHALL 返回可区分的失败原因

#### Scenario: 失败后实例已经就绪

- **WHEN** 上一次启动被判定失败后，锁文件指向的实例已经可以响应 `/healthz`
- **THEN** 重试 SHALL 直接复用该实例并进入主界面，MUST NOT 再次派生子进程

#### Scenario: 无响应实例提供强制重启

- **WHEN** 锁文件记录的进程存活且身份匹配，但 `/healthz` 持续不响应
- **THEN** 失败态 SHALL 显示「强制重启」，普通「重试」MUST NOT 终止该进程

#### Scenario: 强制重启的终止顺序

- **WHEN** 用户确认强制重启
- **THEN** 系统 SHALL 先核验进程身份，再依次尝试优雅终止与强制终止，确认进程退出后才删除指向它的锁并重新拉起
- **AND** 用户在确认框取消时 SHALL 不做任何操作，停留在失败态

#### Scenario: 身份无法核验时不误杀

- **WHEN** 锁记录的进程启动时间无法读取，或与锁的写入时间不匹配（进程号可能被复用）
- **THEN** 强制重启 MUST NOT 终止该进程、MUST NOT 删除锁，SHALL 提示需要人工处理

#### Scenario: 点击退出结束应用

- **WHEN** 用户在失败状态点击「退出」
- **THEN** 应用 SHALL 结束；若存在半启动的守护进程或会话，SHALL 由既有的单例与空转退出机制清理

#### Scenario: 独立助手模式不受影响

- **WHEN** 以独立助手 mode（messageBox / 五个助手）启动进程
- **THEN** 其启动流程 MUST NOT 经过桌面启动状态页，行为与本次变更前一致

### Requirement: Windows 安装器预卸载命令（--uninstall）

桌面主进程 SHALL 识别无值的 `--uninstall` 命令行开关，并在任何窗口、单实例锁、守护进程与
`--mode` 分发之前处理它。该进程 MUST NOT 创建界面、MUST NOT 参与单实例锁、MUST NOT 拉起守护进程。
它 SHALL 先以 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`（不带 `/F`）请求所有其它同映像名进程
优雅退出，等待 5 秒，再以 `taskkill /F /IM geekgeekrun.exe` 强制结束所有残留进程；强制步骤会同时结束
`--uninstall` 自身。
命令结束（或强制步骤未能结束自身）后，进程 MUST 以退出码 0 退出。

该命令 SHALL 只在 Windows 上执行停止动作；其它平台 SHALL 记录并直接退出，MUST NOT 执行 `taskkill`。
`--uninstall` 进程 MUST NOT 删除任何文件、注册表项或用户数据——文件与数据删除仍由 NSIS 卸载器负责。

#### Scenario: 安装器在删除前调用 --uninstall

- **WHEN** NSIS 卸载器在删除任何文件之前运行 `geekgeekrun.exe --uninstall`
- **THEN** 该进程不创建窗口、不抢单实例锁，先执行一次不带 `/F` 的 `taskkill /IM geekgeekrun.exe /FI "PID ne <当前PID>"`
- **AND** 等待 5 秒后执行 `taskkill /F /IM geekgeekrun.exe`，结束所有同名进程（含自身）
- **AND** 它不删除任何程序文件、注册表项或用户数据

#### Scenario: 非 Windows 平台

- **WHEN** 在非 Windows 平台以 `--uninstall` 启动
- **THEN** 进程不执行 `taskkill`，记录后直接退出

#### Scenario: 普通启动不受影响

- **WHEN** 不带 `--uninstall` 启动（含带 `--mode` 的独立助手模式）
- **THEN** 现有的 `--mode` 分发、单实例、窗口创建与守护进程启动行为不变
