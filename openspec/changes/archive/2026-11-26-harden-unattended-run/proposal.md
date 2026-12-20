## Why

本程序的主打用法是「晚上开跑、早上回来看结果」，但有两处会在夜间**静默失效**：

1. cookie 失效时 worker 拉起登录助手并无限等待——`POST /api/ui-requests` 按设计不设固定超时，客户端侧的超时是 24 小时。人不在时窗口永远开着，任务整夜挂死，而心跳正常、界面仍显示「运行中」。
2. 守护进程对可重启原因固定 2 秒重拉、`restartCount` 只展示不判定。profile 损坏或选择器整体失效时，一夜可重启上万次，反复拉起浏览器。

两者都不产生任何告警，用户早上只能看到一个「还在运行」的任务。在补齐夜间可靠性之前，任何「无人值守」的承诺都不成立。

## What Changes

- **界面请求可选超时**：`POST /api/ui-requests` 接受可选 `timeoutMs`。超时后 daemon 终止界面子进程并以 `timedOut: true` 返回；不传时保持现有「无固定超时」行为，其余调用方不受影响。
- **登录助手等待上限**：登录助手（cookie 格式校验与 `userInfo` 失效两处补救）带 10 分钟上限；超时按 `LOGIN_STATUS_INVALID` 终态退出（不可重启），不再挂满整夜。
- **崩溃循环熔断**：守护进程记录每次 worker 的运行时长；「运行不足 60 秒的重启」在 10 分钟窗口内达到 10 次即熔断——停止重启、写入新退出原因 `RESTART_LIMIT_EXCEEDED`（不可重启）并广播。一次健康运行（≥60 秒）清零计数，避免把「每小时一次的额度重试」误判为崩溃循环。
- **任务终态通知**：任务以**不可重启**原因结束时，守护进程读取 `dingtalk.json` 发一条文本通知（含原因、退出码、重启次数）。未配置 token 时静默跳过；发送失败不影响任务收尾。
- **不改**：UI 请求的默认无超时行为、浏览器启动退避、任务心跳与失联回收、退出原因的既有取值与重启判定。

## Capabilities

### New Capabilities

（无新增能力）

### Modified Capabilities

- `daemon-service`：界面请求端点新增可选超时语义——超时时终止界面子进程并如实回报，而不是依赖调用方自行放弃。
- `session-login`：登录助手在无人值守时有等待上限，超时按登录失效终态收场，不再无限挂起。
- `daemon-lifecycle`：新增崩溃循环熔断——短命重启的滑动窗口与终止判定。
- `shared-protocol`：退出原因注册表新增 `RESTART_LIMIT_EXCEEDED`（不可重启）。
- `dingtalk-notification`：新增守护进程侧的终态通知；通知不再只由 worker 内的插件发出。

## Impact

- **代码**：`packages/daemon/src/ui/ui-requests.{service,controller}.ts`、`packages/daemon/src/tasks/task-manager.service.ts`、`packages/daemon/src/notifications/`（新增）、`packages/protocol/exit-reasons.mjs`、`packages/ui/src/main/features/ui-request-client.ts`、`packages/ui/src/main/features/cookie-invalid-handle-plugin.ts`
- **依赖**：`packages/daemon` 新增 workspace 依赖 `@geekgeekrun/dingtalk-plugin`（仅用其 `createTextMessage` / `requestDingtalkNotify`）
- **配置**：读取既有 `dingtalk.json`（已在配置白名单内），不新增配置项、不改配置结构
- **测试**：daemon 单测（超时语义、熔断窗口、通知构造）与 ui 侧单测；不触达真实 BOSS、不联网
