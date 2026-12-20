## Why

浏览器启动退避与征询只对「配置错了、第一次就起不来」有意义。但现在的实现是**无条件的**：任务已经正常跑到登录状态检查之后，浏览器因为运行中的偶发原因重启失败，同样会累计计数、同样会在第 3 次失败时弹窗——而此时任务其实早就在正常工作，弹窗只是打断它。

用户给了明确的边界（以界面为准）：**一旦走到「登录状态检查」这一步（即前一步 Cookie 格式检查变绿），首次初始化就算完成**；此后不再退避、不再弹窗。

## What Changes

- 退避与征询的作用域收窄为**本次运行的首轮初始化**：初始化完成前照旧（3 次尝试 / 5s、10s / 第 3 次失败征询）。
- **初始化完成的判据**：Cookie 格式检查通过（`basic-cookie-check` fulfilled）——界面上它变绿、下一步就是「登录状态检查」。
- 初始化完成之后，浏览器启动失败 MUST NOT 累计计数、MUST NOT 弹窗；按原来的固定 5 秒间隔重试。
- 两个 worker（自动开聊 / 已读不回）都在同一处标记「初始化完成」。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：为「浏览器进程启动失败的重试与征询」加上作用域限制（仅首轮初始化），并补充两个 scenario（初始化前后各一条）。

## Impact

- `packages/utils/browser-launch-backoff.mjs`：新增 `markBrowserLaunchInitialized()` / `isBrowserLaunchInitialized()` / `resetBrowserLaunchInitialization()`；`launchWithBackoff` 在初始化完成后退化为「尝试一次，失败即抛给外层」。
- `cookie-invalid-handle-plugin.ts`（自动开聊）与 `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`（已读不回）在 `basic-cookie-check fulfilled` 处标记。
- 弹窗、协议、daemon 均不变。
