## Why

`add-browser-launch-retry-and-confirm` 把「浏览器启动失败」的退避定为 **6 次尝试 / 135 秒**后征询。实测下来这个节奏对真实场景太长：配置错（可执行文件指向非浏览器）时多等两分钟不会有任何变化，而用户在此期间只看到一个不动的界面。

用户要求降到**首次 + 2 次重试**（共 15 秒）就进入征询。两次重试仍足以跨过一次瞬时故障（上一次 Chromium 没退干净、系统刚好在忙），再起不来就该把决定权交回去。

## What Changes

- 浏览器启动退避的默认次数从 **6 次尝试（5 次等待，135 秒）** 降为 **3 次尝试（首次 + 2 次重试，2 次等待，15 秒）**。
- 等待序列随之只用到 5s、10s 两档；封顶 60s 与倍率保持不动作参数结构。
- 征询时机提前：第 3 次失败即弹窗；弹窗倒计时仍取「下一次退避的等待」（此时为 20s）。
- 其余行为不变：成功即复位、继续则清零重来、中止记 `USER_REFUSED_CONTINUE`、问不到记 `BROWSER_LAUNCH_FAILED`、失败删除临时 profile 目录。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：修改「浏览器进程启动失败的重试与征询」中关于次数与时间窗的表述与对应 scenario。

## Impact

- `packages/utils/browser-launch-backoff.mjs` 的 `BROWSER_LAUNCH_RETRY_DEFAULTS.maxAttempts`：6 → 3。
- 单测中期望的尝试次数、等待序列与弹窗次数同步调整。
- 不涉及协议、界面或 daemon 的改动。
