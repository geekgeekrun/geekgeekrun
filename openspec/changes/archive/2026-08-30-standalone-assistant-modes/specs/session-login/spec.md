## MODIFIED Requirements

### Requirement: BOSS 登录助手窗口与子进程编排

系统 SHALL 通过 CookieAssistant 窗口编排登录：`createCookieAssistantWindow()` MUST 建立一个 960×720、可缩放、自动隐藏菜单栏的窗口（`frame: true`、`autoHideMenuBar: true`、`resizable: true`）并注册 `launch-bosszhipin-login-page-with-preload-extension` 与 `kill-bosszhipin-login-page-with-preload-extension` 两个 IPC 监听。启动登录前，系统 SHALL 先调用 `getLastUsedAndAvailableBrowser()` 解决浏览器可执行文件；若无可用浏览器则 MUST 拉起 BrowserAssistant 自动查找，仍无则提示错误并中止。登录子进程 SHALL 以 `--mode=launchBossZhipinLoginPageWithPreloadExtension` 派生，`stdio` 第 4 位（fd 3）MUST 为 `'pipe'` 作为采集结果回传通道，浏览器路径 MUST 通过 `PUPPETEER_EXECUTABLE_PATH` 环境变量透传。

自本变更起，该助手 SHALL 同时可作为**独立模式**启动（无主窗口、无父窗口），并可由任务进程经守护进程的界面请求唤起（见 `standalone-ui-modes`）。窗口尺寸与属性、fd-3 采集回传、Promise 决议语义、以及浏览器解析顺序均不变；任务进程 MUST NOT 再在自身进程内创建该窗口。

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
