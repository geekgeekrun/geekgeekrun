## Why

退出码今天既是「怎么退的」也是「要不要重启」，还是「给用户看什么」——一个 8 位整数扛三件事，代价已经很具体：

- **它只能表达一个数**。`LOGIN_STATUS_INVALID` 退出时，UI 只知道「82」，不知道卡在哪个岗位、哪一步、上一次成功是什么时候。用户看到的错误提示因此只能是一句泛泛的话。
- **重启策略被迫用环境变量传**。`run-common.ts` 把终态码拼成逗号分隔字符串塞进 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`，daemon 再解析回集合。这是因为退出码本身携带不了「可否重启」这个属性。
- **新增一个失败原因要动三处**：枚举、注入列表、以及守护侧的判定分支。P0 已把前两处收敛到注册表，但只要判据还是数字退出码，第三处就跑不掉。
- **退出码空间本来就窄且被占用**：POSIX 下超过 125 的值与信号、shell 约定冲突，128 以上被信号占据。现在用的是 81–86 这一小段，扩展空间有限且没有任何自解释性。

本变更是 P3：**退出之前先往 EventHub 写一条退出原因，然后用统一的退出码退出**（成功 0、失败 1）。是否重启以上报的原因为准；**注册表里查不到的原因，一律视为可以重启**。

## What Changes

- **worker 退出前上报**：退出路径改为「先 `POST /api/tasks/:id/exit-report` 提交 `{ code, message, detail?, at }`，拿到 ack 后再 `process.exit(ok ? 0 : 1)`」。用 HTTP 而非 WS 是因为上报需要**确认送达**——WS 是单向广播，没有 ack。
- **重启判定改从上报读**：守护进程以 `isRestartable(code)`（P0 已定义，未登记 ⇒ `true`）决定是否重启，不再解析退出码集合。
- **两类没有上报的退出**必须有确定的语义：
  - 崩溃/被杀（没来得及上报）→ 合成 `{ code: 'UNREPORTED_CRASH', restartable: true }`；
  - 用户主动停止 → `{ code: 'USER_STOPPED', restartable: false }`，由守护进程在下发停止时自行记录，不依赖 worker 上报。
- **退出原因可以带上下文**：`detail` 字段承载「卡在哪个岗位、哪一步、已处理多少条」等信息，经 EventHub 广播给 UI 直接呈现，不再是一个需要查表的数字。
- **兼容期保留旧数字码路径**：worker 若未上报而以旧数字码退出，守护进程 SHALL 用 P0 的 `fromLegacyExitCode()` 反查为原因，行为与今天一致。该路径标记 deprecated，随 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 一起在 P8 删除。
- **不做**：不改任何一处「什么情况算 `LOGIN_STATUS_INVALID`」的判定逻辑——本变更只换承载方式，不换判据；不动 `DOWNLOAD_DEPENDENCIES` 的退出码 `80`（它经 fd 3 管道直接与 UI 通信，不是守护进程管理的 task，属 P5 的 UI 出口改造范围）。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `daemon-service`: 新增退出原因上报端点的契约——上报的时机、载荷、ack 语义，以及守护进程对「未上报即退出」与「主动停止」两类情形的合成规则。
- `process-management`: 两条重启相关 requirement 改写——UI 侧守护的重启判定由「退出码是否在 no-restart 集合内」改为「上报原因是否可重启」；CLI 侧守护的「是否有意退出」判定同样改从上报读，`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 降级为兼容路径。
- `read-no-reply-reminder`: 两条 requirement 中「`process.exit(对应退出码)`」的表述改为「上报退出原因后以统一退出码退出」；**原因名称与触发条件一字不变**，变的只是承载方式。

## Impact

- **改动**：`packages/daemon/`（上报端点、合成规则、重启判定）、`packages/pm/daemon.js`（重启判定改读原因）、`packages/ui/src/main/flow/{GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN,READ_NO_REPLY_AUTO_REMINDER_MAIN}/index.ts`（退出点改为先上报）、`packages/run-core-of-geek-auto-start-chat-with-boss/{main.mjs,daemon-main.mjs}`（同上）、`packages/ui/src/main/features/run-common.ts`（不再注入 no-restart 环境变量）。
- **协议**：`@geekgeekrun/protocol` 增加 `UNREPORTED_CRASH` 与 `USER_STOPPED` 两条原因；两者都**没有** `legacyExitCode`——它们不是程序主动产生的退出码，而是守护进程的合成结论。
- **测试**：新增集成测试覆盖「终态原因不重启」「未知原因可重启」「无上报崩溃合成 `UNREPORTED_CRASH`」「主动停止合成 `USER_STOPPED`」「上报后 ack 超时的处置」；`run-common.test.ts` 需相应更新（它断言的注入行为被移除）。
- **合并顺序风险**：`read-no-reply-reminder` 的两条 requirement 同时也是在途变更 `migrate-read-no-reply-reminder` 的修改目标。若后者先落地并归档，本变更的 delta **必须以归档后的正文为基线重取**，否则会把 Playwright 迁移的内容改回去。这一条在 tasks 中单列为前置检查。
- **风险**：中。真正的难点是**上报与退出之间的窗口**——进程在 ack 未达时被杀、或 daemon 已不可达，都必须落回合成路径而不是卡住不退出。design 给出具体口径。
- **前置**：P0（原因注册表）、P1（HTTP 端点）、P2（task 身份与 owner 模型——上报要带 `taskId`）。
