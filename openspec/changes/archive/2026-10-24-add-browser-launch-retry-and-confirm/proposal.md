## Why

浏览器进程「起不来」时，worker 内的重试是**固定 5 秒、没有上限**（KI-29）。把可执行文件配成一个存在、可执行、但并非浏览器的程序（实测 TextEdit）后，它会每 5 秒起一次、永不停止；每次尝试还泄漏一个临时 profile 目录（实测累计 1498 个 / 848MB）。而这轮循环里进程一直活着、心跳正常，任何**进程级**看护都够不着。

这条行为目前只存在于代码与已删除的进程级熔断实现里，**主 spec 没有任何记载**（`pause-and-confirm-on-restart-loop` 的 delta 从未并入主 spec，其落地口径已改为浏览器启动层）。本变更把「浏览器启动失败的重试与征询」正式写进 `browser-automation`。

## What Changes

- 浏览器**启动失败**按指数退避重试：5s → 10s → 20s → 40s → 60s（封顶），**6 次尝试 / 5 次等待 / 合计 135 秒**；成功启动一次即复位。
- 次数耗尽后**征询用户**：弹窗「浏览器进程在 xx 秒内重启了 xx 次，您的浏览器配置可能存在问题；是否继续运行？」，默认项「是的，继续运行」带倒计时（时长 = 下一次退避的等待），到点自动选中；另一项「中止执行」。
- 继续 → 计数清零、重新来一轮；中止 → `USER_REFUSED_CONTINUE`（不可重启）终态结束；征询无法呈现 → `BROWSER_LAUNCH_FAILED`（不可重启）终态结束，不假定用户同意。
- 每次启动失败删除该次新建的临时 profile 目录。
- 两个 worker（自动开聊 / 已读不回）共用同一套策略。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `browser-automation`：新增 requirement「浏览器进程启动失败的重试与征询」——退避参数、复位口径、耗尽后的征询与两种应答、以及征询不可用时的收场。

## Impact

- **新增**：`packages/utils/browser-launch-backoff.mjs`（纯策略）、`BROWSER_LAUNCH_FAILED` 退出原因、messageBox 的倒计时能力与「按钮下标 → 进程退出码」。
- **改动**：两个 worker 的浏览器启动点、`ui-request-client`（征询文案与退出码映射）、messageBox 的参数与渲染。
- **依赖**：征询弹窗依赖守护进程派生的独立 UI 进程（P5 的 `--mode=messageBox`）；worker 侧仍不引入 Electron（`verify:worker-clean` 不变式）。
- **与已归档变更的关系**：`pause-and-confirm-on-restart-loop`（2026-09-02）的落地口径已改为**浏览器启动级别**，其归档目录顶部有指向说明；本变更把它落成主 spec 里的正式 requirement。
