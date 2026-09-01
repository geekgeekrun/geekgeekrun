## MODIFIED Requirements

### Requirement: worker 生命周期管理与基于退出码的自动重启

守护进程 SHALL 管理每个任务从启动、意外退出后自动重启、到被主动停止的完整状态机。启动请求 MUST 先按幂等键去重，随后派生进程（使其自成可整体终止的进程组，见 `daemon-lifecycle`）并注入其身份与重启计数。

是否重启 SHALL **仅**由退出原因决定（见 `daemon-service` 与 `shared-protocol`）。自本变更起，按数字退出码判定或反查的兼容路径整条移除：`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 环境变量不再被注入也不再被解析，任务的退出码只表达成功或失败两种状态，MUST NOT 再承载任何原因信息。

#### Scenario: worker 意外退出后延迟自动重启

- **WHEN** 任务以可重启的原因退出，且未被标记为主动停止
- **THEN** 守护进程 SHALL 广播任务退出事件（标明将重启），延迟约 2000ms 后二次校验该任务确实既不在运行也未被标记停止，才以累加后的重启计数重新派生

#### Scenario: 终态退出码不触发重启

- **WHEN** 任务上报了一个不可重启的原因后退出
- **THEN** 守护进程 SHALL 不重启该任务

#### Scenario: 注入集合的来源改为派生后结果不变

- **WHEN** 检查任务派生时注入的环境变量
- **THEN** 其中 MUST NOT 再出现 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`——该变量的注入与解析已随数字退出码兼容层一并移除，重启判定完全由退出原因决定

#### Scenario: 退出码不再表达原因

- **WHEN** 任务以非零退出码退出但未上报任何原因
- **THEN** 守护进程 SHALL 按未上报崩溃处置，MUST NOT 尝试从退出码反查原因

## REMOVED Requirements

### Requirement: 守护进程 IPC 传输层与连接分类记账

**Reason**: 该 requirement 描述的是基于命名管道/Unix 套接字的 JSONL 传输层。自守护进程提供本地 HTTP + WebSocket 服务端起，它一直作为过渡期的第二条通道并存；全部调用方迁移完成后，保留它意味着每一次改动都要同时考虑两条路径、每一个故障都要先判断「是哪条路径」。并行是过渡手段，不是终点。

**Migration**: 全部请求—响应改用 HTTP 端点，全部广播改用 WebSocket 事件流（见 `daemon-service`）。就绪判定由 fd 3 带外通道改为对健康检查端点的探活。连接分类记账由会话与任务归属模型取代（见 `daemon-lifecycle`）。

### Requirement: 客户端连接与 _callbackUuid 请求-响应配对

**Reason**: 该配对机制是在面向流的单向 JSONL 之上手写的请求—响应语义。HTTP 本身就提供这一语义，保留手写实现只是维护一份必然与协议行为不完全一致的复制品。仓库中曾同时存在两份同构实现（守护进程侧的 `_callbackUuid` 与数据库通道侧的 `_uuid`），后者已在数据面迁移时移除，本变更移除前者。

**Migration**: 请求—响应由 HTTP 提供；服务端主动推送由 WebSocket 事件流提供，不再需要以空标识区分广播与响应。
