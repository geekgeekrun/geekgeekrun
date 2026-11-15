## MODIFIED Requirements

### Requirement: 首次启动协议门槛与模态窗口惯用法

主进程 MUST 由 `features/first-launch-notice-window.ts` 把守首启协议门槛：以标志文件 `~/.geekgeekrun/storage/ui-first-launch-notice-flag` 是否存在决定是否弹出 `#/first-run-readme` 窗口；用户同意后 MUST 写入标志文件（含 `buildInfo.version`），用户拒绝（关窗且未同意）时调用方 MUST 直接退出应用。

自本变更起，`#/first-run-readme` 页面 MUST 只做宿主：协议正文由独立包 `@geekgeekrun/landing-page` 构建的 `landing-page/page.html#/term-of-use` 经 iframe 呈现，页面自身 MUST NOT 再内置条款正文。外层「我同意」按钮 MUST 通过 `postMessage` 向 iframe 发送 `geekgeekrun:check-agreement`，仅在收到 `geekgeekrun:agreement-result` 且 `ok === true` 后才发送 `first-launch-notice-approve`；未收到 `true` 时 MUST 保持窗口打开。标志文件也可能由 NSIS 安装器在安装阶段写入（见 `landing-page` 能力），此时首次运行 MUST 直接跳过协议窗口。

项目全部模态窗口 MUST 遵循统一惯用法：以 Promise 包裹一次性 IPC 事件（`ipcMain.once`）+ 窗口 `closed` 收尾，成功置 `processDone` 后 `resolve`，否则 `reject`（用户取消）；`login-with-cookie-assistant`、`config-with-browser-assistant`、`open-browser-download-window` 均如此。

自本变更起，该惯用法中的**父窗口与模态属性 SHALL 是可选的**：有父窗口时保持既有模态行为，无父窗口时以独立窗口呈现（见 `standalone-ui-modes`）。Promise 决议语义、一次性 IPC 与 `closed` 收尾均不变。

#### Scenario: 首次启动用户不同意条款

- **WHEN** 标志文件缺失，弹出首启必读窗口后用户关闭而未点同意
- **THEN** `waitForUserApproveAgreement()` 以「用户取消」reject，`pre-enter-setting-ui` 捕获后退出应用

#### Scenario: 已确认过条款的后续启动

- **WHEN** 标志文件已存在（应用内同意过，或安装器在安装时已写入）
- **THEN** 主进程跳过首启弹窗，直接进入设置界面

#### Scenario: 条款未全部勾选时点击同意

- **WHEN** 用户在 iframe 中未勾选全部条款，点击外层的「我同意」按钮
- **THEN** 页面 MUST NOT 发送 `first-launch-notice-approve`，窗口保持打开，未勾选条款被高亮并显示提示

#### Scenario: 无父窗口时惯用法仍成立

- **WHEN** 某个遵循该惯用法的窗口在没有主窗口的情况下被创建
- **THEN** 窗口 SHALL 以独立窗口成功创建，其 Promise 决议语义 SHALL 与有父窗口时一致
