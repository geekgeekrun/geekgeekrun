## MODIFIED Requirements

### Requirement: 守护进程 IPC 传输层与连接分类记账

守护进程 SHALL 作为一个不带 GUI 的 Electron 进程运行，内部起一个 `net` 服务器监听平台相关端点：Windows 用命名管道 `\\.\pipe\<name>`，其它平台用 `os.tmpdir()` 下的 `<name>.sock` Unix 套接字；管道名取自环境变量 `GEEKGEEKRUND_PIPE_NAME`，缺省时生成 `geekgeekrun-d_<randomUUID()>` 并写回同名环境变量。所有客户端消息 MUST 为 JSONL（每行一个 JSON），用 `split2` 按行切分以规避 TCP 分包。守护进程 SHALL 用 `workers`（Map）、`userProcessClients`（Set）、`stoppedWorkers`（Set）、`pidToProcessInfoMap`（Map）、`socketToWorkerIdSetMap`（WeakMap）几组结构把不同角色连接分开记账。

自本变更起，同一个守护进程 SHALL **同时**监听第二个端点：一个绑定回环地址的 HTTP + WebSocket 服务端（契约见 `daemon-service`）。两条通道同进程、共生共死，但 MUST 各自独立记账——新服务端 MUST NOT 读写上述任何一组 JSONL 侧结构，JSONL 侧的消息格式、连接分类与行为 SHALL 一字不变。新服务端启动失败 MUST NOT 影响 JSONL 通道可用。

#### Scenario: fd 3 带外通道同步守护就绪

- **WHEN** 守护进程服务器 `listen` 成功或失败
- **THEN** 系统 SHALL 向 `fs.createWriteStream(null, { fd: 3 })` 写 `{ type: 'DAEMON_READY' }`（成功）或 `{ type: 'DAEMON_FATAL', error }`（失败），拉起方靠读 `daemonProcess.stdio[3]` 判定就绪，收到 `DAEMON_READY` 才 resolve

#### Scenario: GUI 连接断开时连带停止其所属 worker

- **WHEN** 某个发起过 `start-worker` 的 socket 连接 `close`
- **THEN** 守护进程 SHALL 把它从 `userProcessClients` 移除，并取出该 socket 在 `socketToWorkerIdSetMap` 名下的 workerId 集合，逐个 `stopWorker()`，以避免留下孤儿任务

#### Scenario: 两个端点在同一进程内并存

- **WHEN** 守护进程启动完成
- **THEN** 命名管道/Unix 套接字端点与回环 HTTP/WebSocket 端点 SHALL 同时可用，且 `DAEMON_READY` 的语义 SHALL 仍以 JSONL 端点 `listen` 成功为准（拉起方的就绪判定不变）

#### Scenario: 新端点上的连接不进入 JSONL 侧记账

- **WHEN** 客户端连上 WebSocket 端点
- **THEN** 该连接 MUST NOT 出现在 `userProcessClients` 中，也 MUST NOT 影响 `workers` / `stoppedWorkers` 的任何条目
