## MODIFIED Requirements

### Requirement: 首次启动协议门槛与模态窗口惯用法

主进程 MUST 由 `features/first-launch-notice-window.ts` 把守首启协议门槛：以标志文件 `~/.geekgeekrun/storage/ui-first-launch-notice-flag` 是否存在决定是否弹出 `#/first-run-readme` 窗口；用户同意后 MUST 写入标志文件（含 `buildInfo.version`），用户拒绝（关窗且未同意）时调用方 MUST 直接退出应用。

项目全部模态窗口 MUST 遵循统一惯用法：以 Promise 包裹一次性 IPC 事件（`ipcMain.once`）+ 窗口 `closed` 收尾，成功置 `processDone` 后 `resolve`，否则 `reject`（用户取消）；`login-with-cookie-assistant`、`config-with-browser-assistant`、`common-job-condition`、`open-browser-download-window` 均如此。

自本变更起，该惯用法中的**父窗口与模态属性 SHALL 是可选的**：有父窗口时保持既有模态行为，无父窗口时以独立窗口呈现（见 `standalone-ui-modes`）。Promise 决议语义、一次性 IPC 与 `closed` 收尾均不变。

#### Scenario: 首次启动用户不同意条款

- **WHEN** 标志文件缺失，弹出首启必读窗口后用户关闭而未点同意
- **THEN** `waitForUserApproveAgreement()` 以「用户取消」reject，`pre-enter-setting-ui` 捕获后退出应用

#### Scenario: 已确认过条款的后续启动

- **WHEN** 标志文件已存在
- **THEN** 主进程跳过首启弹窗，直接进入设置界面

#### Scenario: 无父窗口时惯用法仍成立

- **WHEN** 某个遵循该惯用法的窗口在没有主窗口的情况下被创建
- **THEN** 窗口 SHALL 以独立窗口成功创建，其 Promise 决议语义 SHALL 与有父窗口时一致
