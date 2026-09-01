## Why

P1 到 P7 每一步都遵守了同一条纪律：**新东西并行加，旧东西不动**。代价是到了这一步，仓库里同时存在两套完整的进程间通信设施：

- JSONL over 命名管道/Unix 套接字 + `split2` + 手写的 `_callbackUuid` 配对（`pm/daemon.js` 与 `connect-to-daemon.ts`）；
- HTTP + WebSocket + 令牌（`packages/daemon` 与 `client-sdk`）。

以及两套退出语义（数字退出码的兼容反查 vs 退出原因上报）、一处未收敛的数据库直连（任务的写路径）、一个还在走 fd 3 的独立进程（依赖下载）。

**并行是过渡手段，不是终点。**留着它们的代价是每一次改动都要考虑两条路径、每一个新人都要读两遍、每一个 bug 都要问「是哪条路径」。

本变更是 P8：拆掉脚手架。它主要是**删代码**。

## What Changes

- **删除旧 JSONL 协议**：`packages/pm/daemon.js` 的 `net` 服务器、`split2` 解析、`_callbackUuid` 配对表，以及客户端侧对应的 `connect-to-daemon.ts`。`@geekgeekrun/pm` 包整体退休。
- **删除 fd 3 就绪握手**：`DAEMON_READY` / `DAEMON_FATAL` 带外通道改为经 `/healthz` 探活判定就绪。
- **删除数字退出码兼容层**：`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的注入与解析、`fromLegacyExitCode()` 反查路径、以及注册表中的 `legacyExitCode` 字段。退出原因成为唯一表达。
- **任务写库收敛到 HTTP**：任务不再直连数据库——它们经 `sqlite-plugin` 的 tapable hook 被动落库，本变更把 hook 的落库实现改为调用守护进程端点。**这是本变更唯一有实质风险的一项**，P4 明确把它推迟到了这里。
- **收编依赖下载进程**：`DOWNLOAD_DEPENDENCIES` 的 fd 3 通道与退出码 `80` 改为走统一的界面请求与退出原因上报（P5 已为它建好了出口，只是当时没收编）。
- **不做**：不改任何业务行为；不做性能优化；不重构还在用的代码。**本变更如果新增了功能，说明范围错了。**

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `process-management`: 「守护进程 IPC 传输层与连接分类记账」与「客户端连接与 `_callbackUuid` 请求-响应配对」两条 requirement 整条移除；「worker 生命周期管理与基于退出码的自动重启」移除其数字退出码兼容路径。
- `daemon-service`: 「新旧两扇门同进程并存且互不干扰」requirement 整条移除——不再有两扇门。
- `shared-protocol`: 「旧数字退出码的双向映射与派生视图」requirement 整条移除。
- `data-persistence`: 「TypeORM DataSource 初始化」requirement 更新——多方打开收敛为守护进程独占，P4 记下的中间态在此终结。

## Impact

- **删除**：`packages/pm/`（整包）、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts`、协议包中的 legacy 映射、`attachListenerForKillSelfOnParentExited.ts` 的 ppid 轮询兜底（届时已无必要）。
- **改动**：`sqlite-plugin` 的 hook 落库实现（改为调用端点）、`LAUNCH_DAEMON.ts`、`launch-daemon.ts`（就绪判定改 `/healthz`）、`DOWNLOAD_DEPENDENCIES`。
- **⚠️ 本变更的 delta 必然过时**：它是对着**今天的**主 spec 写的，而 P0–P7 归档后主 spec 会大幅改变。实施前 **MUST** 以届时的主 spec 正文为基线重取全部 delta。这一条在 tasks 中列为第 0 步，不是提醒而是前置条件。
- **风险**：中。删除本身低风险（删错了测试会红），但**任务写库改走 HTTP** 是实质改造：它触及 `sqlite-plugin` 的 hook 契约与 CLI 链路，且写入失败的处置语义（重试？丢弃？阻塞任务？）需要明确定义——直连时代这个问题被 SQLite 的文件锁掩盖了。
- **收益的可观测信号**：`grep -r "_callbackUuid\|split2\|DAEMON_READY\|legacyExitCode"` 全仓归零。
