## Why

`scope-browser-launch-retry-to-first-init` 把「首次初始化完成」的判据定成了 **Cookie 格式检查通过**。这个点太早：Cookie 格式合法不等于登录有效，真正的「浏览器已经可用」要等 **登录状态检查** 变绿。

用户纠正：**登录状态检查变绿 = 首次初始化完成**，此前不应当视为初始化完成。

## What Changes

- 初始化完成的判据从 `basic-cookie-check fulfilled` 改为 **`login-status-check fulfilled`**。
- 两个 worker 的标记点随之移动：自动开聊在 `cookie-invalid-handle-plugin` 的 `userInfoResponse.code === 0` 分支；已读不回在它自己的 `login-status-check fulfilled` 处。
- 其余行为不变：初始化前 3 次尝试退避 + 征询；初始化后单次尝试、固定 5 秒重试、不征询。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：修正「浏览器进程启动失败的重试与征询」里初始化完成的判据与两条相关 scenario。

## Impact

- 只改标记点与文案：`cookie-invalid-handle-plugin.ts`、`READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`、模块注释。
- 退避策略、弹窗、协议均无改动。
