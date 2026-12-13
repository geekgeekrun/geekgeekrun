## MODIFIED Requirements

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
