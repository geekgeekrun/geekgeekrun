## Context

`reduce-browser-launch-retry-attempts` 把征询提前到第 3 次失败（15 秒）。但它仍是**无条件**的：任务已经正常跑起来之后，浏览器因运行期原因重启失败也会触发同一套计数与弹窗。

用户以界面为判据给出边界：**「登录状态检查」这一步开始之前（即 Cookie 格式检查变绿）算首次初始化完成**。

## Goals / Non-Goals

**Goals**
- 让退避与征询只服务于「配置起不来」，不打扰已经在正常运行的任务。
- 判定点与用户看到的界面一致（Cookie 格式检查变绿）。

**Non-Goals**
- 不改变初始化完成前的参数（3 次 / 5s、10s / 征询）。
- 不给运行期故障新增重试机制——外层仍是原来的固定 5 秒循环。

## Decisions

### D1：判定点选 `basic-cookie-check fulfilled`

界面上的步骤顺序是 `worker-launch → puppeteer-executable-check → basic-cookie-check → login-status-check`。用户说「走到登录状态检查、前一步变绿」就算初始化完成，那么最精确且最容易被 UI 观察到的信号就是 **Cookie 格式检查通过**。

选 `login-status-check fulfilled` 太晚：那时已经发过用户信息请求，浏览器早就在正常工作；而且登录无效时会 rejected，初始化完成的判定会被拖到失败路径上。

### D2：标记放在两个 worker 各自的 `basic-cookie-check fulfilled` 处

自动开聊的这步在 `cookie-invalid-handle-plugin.ts` 里发出；已读不回在自己的 `mainLoop` 里发。两处都调用 `markBrowserLaunchInitialized()`，其余代码不动。

### D3：初始化完成后「不退避」= 单次尝试 + 抛给外层

`launchWithBackoff` 检测到已初始化就只调用一次 `launch()`，失败直接把原始错误抛出去。外层 worker 的 `while (true)` catch 仍会 `sleep(5s)` 后重来——这就是改动前的行为，没有计数、没有弹窗。

不在这里自己重试，是为了保持「重试节奏只有一个地方决定」：首轮由退避模块决定，之后由外层固定间隔决定。

### D4：开关是进程内状态

一个 worker 进程只跑一次任务，时钟与进程同生共死；不需要持久化，也不做跨重启继承。

## Risks / Trade-offs

- **[初始化后浏览器起不来]**：不再有弹窗，任务会按 5 秒循环重试，用户只能从日志看到。这是用户明确要的取舍：初始化已完成意味着配置没问题，运行期故障不该打断。
- **[判定点偏早]**：Cookie 格式检查通过时，登录状态可能仍无效。但那种情况有独立的终态原因（`LOGIN_STATUS_INVALID`），与启动重试无关。
