# process-management Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.

## Requirements

### Requirement: Electron 三进程模型（UI / 守护 / worker）

系统在 Electron 形态下 SHALL 通过同一可执行文件（`process.argv[0]`）按 `--mode` 参数反复自我 spawn，形成三种进程角色：默认分支为 UI 进程（`GEEKGEEKRUN_PROCESS_ROLE = 'ui'`），`--mode=launchDaemon` 为守护进程（加载 `@geekgeekrun/pm/daemon.js`），`--mode=geekAutoStartWithBossMain` / `readNoReplyAutoReminderMain` 等内部模式为承载 Puppeteer 自动化的 worker 进程。UI 进程 SHALL 先 `launchDaemon()` 再 `openSettingWindow()`；worker 进程 MUST 通过守护进程把状态回传 UI。

#### Scenario: UI 进程启动时拉起守护进程

- **WHEN** UI 进程调用 `launchDaemon()`，先确保一个持久化管道名 `ipc-pipe-name`（存于 storage 文件）并尝试 `connectToDaemon()`
- **THEN** 若连接失败，系统 SHALL `spawn(process.argv[0], ['--mode=launchDaemon'], { detached, stdio: [...,'pipe'] })` 拉起守护进程，并通过 fd 3 上的 `DAEMON_READY` / `DAEMON_FATAL` 握手确认；端口/管道冲突时换名重试一次

#### Scenario: 用户点击开始自动开聊触发 worker spawn

- **WHEN** 用户点击「开始自动开聊」，UI 侧 `runCommon({ mode })` 向守护进程发送 `start-worker`
- **THEN** 守护进程 SHALL 以 `spawn(process.argv[0], ['--mode=...Main', '--run-record-id', ...])` 启动独立 Electron worker 子进程，worker 反向 `connectToDaemon()` 并发 `ping`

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

### Requirement: worker 生命周期管理与基于退出码的自动重启

守护进程 SHALL 管理每个 worker 从启动、意外退出后自动重启、到被主动停止的完整状态机。`start-worker` 进入 `handleMessage` 后 MUST 先按 `workers.has(workerId)` 幂等去重，随后 `startWorker` 用 `child_process.spawn` 启动进程（`stdio: ['ignore','pipe','pipe']`），并注入 `GEEKGEEKRUND_WORKER_ID` 与 `GEEKGEEKRUND_RESTART_COUNT` 环境变量。worker `exit` 时，是否重启 SHALL 由退出码决定：`noAutoRestartExitCodeSet` 初始为 `{0}` 并并入 `env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 中逗号分隔的码，`shouldRestart = !noAutoRestartExitCodeSet.has(code)`。

该环境变量所携带的码集合 SHALL 由共享协议包的退出原因注册表按 `restartable === false` 派生（见 `shared-protocol`），MUST NOT 由调用方手写列举；集合内容与传输格式保持不变，守护进程侧的判定逻辑亦不变。

#### Scenario: worker 意外退出后延迟自动重启

- **WHEN** worker 以不在 no-restart 集合内的退出码 `exit`，且该 workerId 不在 `stoppedWorkers` 中
- **THEN** 守护进程 SHALL 广播 `worker-exited{restarting:true}`，延迟 2000ms 后二次校验 `!workers.has(workerId) && !stoppedWorkers.has(workerId)` 才以累加后的 `restartCount` 重新 `startWorker`

#### Scenario: 终态退出码不触发重启

- **WHEN** worker 以 `0(NORMAL)` / `82(LOGIN_STATUS_INVALID)` / `85(PUPPETEER_IS_NOT_EXECUTABLE)` / `86(LLM_UNAVAILABLE)` 之一退出（后三者由 `run-common.ts` 经 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 注入）
- **THEN** 守护进程 SHALL 不重启该 worker；而 `81(COOKIE_INVALID)` / `83(ERR_INTERNET_DISCONNECTED)` / `84(ACCESS_IS_DENIED)` 及其它非 0 码仍会被 2000ms 后重启

#### Scenario: 注入集合的来源改为派生后结果不变

- **WHEN** `run-common.ts` 改为从注册表派生该集合并注入
- **THEN** 注入值 SHALL 仍为 `82,85,86`（顺序不构成契约），守护进程的重启行为 SHALL 与迁移前逐条一致

### Requirement: stoppedWorkers 停止/重启竞态防护

`stopWorker` MUST 在第一行**无条件** `stoppedWorkers.add(workerId)`，即使此刻 `workerInfo` 已不存在，以此作为"停止意图"标记消除自动重启（2 秒延迟）与主动停止两条异步路径之间的交错窗口。守护进程 SHALL 保证一次停止只压制一次重启，标记由"下一次相关的 exit 处理"负责摘除，而不会永久禁止该 workerId 未来再被启动。系统还 SHALL 提供协作式退出：worker 周期性发 `check-should-exit`，守护进程回 `shouldExit = stoppedWorkers.has(workerId) || !workers.has(workerId)`。

#### Scenario: 重启延迟期间收到 stop 取消重启

- **WHEN** worker 已 `exit` 并排定了 2000ms 后的重启，但延迟期间 `stop-worker` 到达并打上 `stoppedWorkers` 标记
- **THEN** 定时器到点的二次校验 SHALL 因标记为真而取消重启，转而清理标记并补发一条 `worker-exited{restarting:false}`

#### Scenario: stop 抢在 worker 入表之前

- **WHEN** `stop-worker` 到达时目标 worker 尚未在 `workers` 表中（如 UI 抢跑）
- **THEN** `stopWorker` SHALL 仍已把标记置上并直接广播 `worker-disconnected` 返回，使未来任何以该 id `exit` 的进程都不会被误重启

### Requirement: 客户端连接与 _callbackUuid 请求-响应配对

UI 主进程与 worker 进程 SHALL 复用 `connect-to-daemon.ts` 连接同一守护进程，并在面向流的单向 JSONL 之上实现基于 `_callbackUuid` 的请求—响应配对。`sendToDaemon(message, { needCallback, timeout })` MUST 为每条消息生成 `_callbackUuid = randomUUID()` 并随消息体写出；当 `needCallback` 为真时把 `{resolve, reject}` 以该 UUID 为键存入模块级 `waitForCallbackTaskMap` 并返回 Promise。守护进程主动广播（`broadcastToGUI`）的消息 SHALL 使用 `_callbackUuid = null`，从而不会误触发任何等待中的 Promise。

#### Scenario: 守护进程响应回填 UUID 触发 resolve

- **WHEN** 守护进程 `sendResponse` 把原样的 `_callbackUuid` 回填到响应里发回客户端
- **THEN** 客户端 SHALL 据此在 `waitForCallbackTaskMap` 中命中条目并 `resolve`/`reject`，然后删除该条目

#### Scenario: 广播消息不匹配任何挂起 Promise

- **WHEN** 客户端收到 `_callbackUuid` 为 `null` 的广播消息（如 `worker-to-gui-message`、`worker-exited`、`status`）
- **THEN** 系统 SHALL 仅经 `daemonEE.emit('message')` 派发给监听者，不匹配 `waitForCallbackTaskMap` 中任何条目

### Requirement: worker 侧回路——启动握手、退出探测、截图与孤儿自杀

被守护进程 spawn 的 worker SHALL 通过反向连接守护进程形成一条独立回路，用于宣告就绪、探测是否应退出、推送页面截图、以及在守护进程死亡时自我了断。worker MUST 在启动时依次 `initPublicIpc()`、`connectToDaemon()`、发 `ping`（带回调），再发 `worker-to-gui-message` 上报 `prerequisite-step-by-step-check`（`step.id='worker-launch'`，`status='fulfilled'`）后进入主流程。worker MUST 调用 `attachListenerForKillSelfOnParentExited()`，每 1000ms 用 `process.kill(parentPID, 0)` 探测父进程存活，一旦抛错即 `process.exit(0)`，从而在守护进程崩溃时不留孤儿。

#### Scenario: worker 周期性探测退出并推送截图

- **WHEN** worker 的截图循环每轮（`PeriodPushCurrentPageScreenshotPlugin`，`SCREENSHOT_INTERVAL_MS = 2500`）先调用 `checkShouldExit()`
- **THEN** 若返回 `shouldExit` 为真，截图循环 SHALL 仅停止推送并 `return`（`app.exit()` 由主循环负责，不在截图循环内）；否则把当前页截成 jpeg/base64（quality 60、非全页）以 `worker-screenshot` 发给守护进程缓存进 `workerInfo.latestScreenshot`

#### Scenario: 守护进程转发前置检查步骤状态

- **WHEN** 守护进程收到 worker 发来的带 `step.id` 的 `worker-to-gui-message`
- **THEN** 守护进程 SHALL 先把 prerequisite 状态存进 `workerInfo.runtimeStorage.stepStatusMapByStepId` 再广播给 GUI，使 `get-status` 也能带出这些步骤状态

### Requirement: UI 主进程 ↔ 渲染进程 IPC 与守护广播转发桥

渲染进程 SHALL 通过预加载脚本用 `contextBridge.exposeInMainWorld` 暴露的 `window.electron`（`@electron-toolkit/preload` 的 `electronAPI`）与主进程通信，`window.electron.ipcRenderer.invoke/on` 为唯一业务通道（`window.api` 为空对象）。主进程 SHALL 用 `initPublicIpc()` 注册与角色无关的公共通道，并在设置窗口就绪后追加 `initIpc()` 注册进程管理通道（`run-geek-auto-start-chat-with-boss`、`stop-geek-auto-start-chat-with-boss`、`get-task-manager-list`、`stop-task` 等）。主进程 MUST 把守护进程经 `daemonEE` 到达的广播转成 `webContents.send` 推给界面，并在设置窗口启动时向守护进程发 `ping` + `user-process-register` 把自己登记为 GUI 客户端。

#### Scenario: 渲染进程发起启动任务

- **WHEN** 渲染进程 `ipcRenderer.invoke('run-geek-auto-start-chat-with-boss')`
- **THEN** 主进程 SHALL 调用 `runCommon({mode:'geekAutoStartWithBossMain'})` 向守护进程发 `start-worker`，并监听 `daemonEE` 把 `worker-to-gui-message` / `worker-exited` 转发给渲染进程

#### Scenario: 停止任务经 worker-exited 后发送 stop-worker

- **WHEN** 渲染进程调用 `stop-geek-auto-start-chat-with-boss`
- **THEN** 主进程 SHALL 等 `worker-exited` 后 `sendToDaemon({ type: 'stop-worker' })`，并正确 `daemonEE.off()` 解绑监听器

### Requirement: UI 只读数据库的 worker_threads 通道

设置界面展示开聊记录、职位/公司/BOSS 库等数据的查询 SHALL 在主进程内通过 Node.js worker_threads 工作线程异步执行，避免 TypeORM/SQLite 阻塞主进程事件循环。`initDbWorker()` MUST 在线程不存在或已退出时创建线程，等待线程发回 `DB_INIT_SUCCESS` 才 resolve、`DB_INIT_FAIL` 则 reject 并 `terminate()`；线程 `exit` 时记下退出码并置空，下次查询自动重建（惰性重连）。线程侧入口 SHALL 先 `import 'reflect-metadata'`，用 `initDb(getPublicDbFilePath())` 打开公开（只读副本）库，并以 `payloadHandler` 分派表按 `type` 执行 TypeORM 查询。

#### Scenario: 查询用 _uuid 配对回执

- **WHEN** 主进程 `createWorkerPromise(data)` 生成 `_uuid = randomUUID()` 并 `worker.postMessage({_uuid, ...data})`
- **THEN** 系统 SHALL 挂一次性 `message` 监听，直到收到 `_uuid` 匹配的 `{_uuid, data}` 回执才 resolve 并解绑，此配对模式与守护进程侧 `_callbackUuid` 同构、仅载体换成 `MessagePort`

#### Scenario: 只读通道中的写入例外

- **WHEN** `run-common.ts` 在启动任务前调用 `saveAndGetCurrentRunRecord()` 以取得 `runRecordId`
- **THEN** db worker 线程 SHALL 向 `AutoStartChatRunRecord` 写入一条运行记录（此为该"只读"通道中唯一的写入项，其余分派项均为查询）

### Requirement: CLI 链路的守护重启策略（独立于 UI pm 守护进程）

纯 CLI 链路 SHALL 由 `daemon-main.mjs` 守护 `main.mjs`，且这是一套独立于 UI 体系 `packages/pm/daemon.js` 的实现。`daemon-main.mjs` MUST 在子进程以**有意退出**的错误码退出时不重启、直接透传退出码；否则视为未捕获的内部错误，等待 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms）后重启。

「是否为有意退出」SHALL 以共享协议包的退出原因注册表为准（见 `shared-protocol`）。CLI 与 UI MUST NOT 再各自维护一份退出码枚举——两者收敛为同一注册表的派生视图，各成员取值不变。收敛后 CLI 侧的已知码集合补齐 `LLM_UNAVAILABLE=86`；因 `main.mjs` 不产出该码，CLI 链路的运行时行为不变。

CLI 与 UI 两条链路对同一个码的处置**本就不同、且继续不同**：CLI 问的是「子进程是不是有意退出」（是则透传），UI 问的是「这个原因该不该重启」。因此 `81` / `83` / `84` 在 CLI 下不重启、在 UI 下会被重启，这一差异 SHALL 保持不变。

#### Scenario: main.mjs 内层按错误消息映射为退出码

- **WHEN** `main.mjs` 的 `while (true)` 捕获 `mainLoop` 抛错
- **THEN** 系统 SHALL 在错误消息匹配到 `LOGIN_STATUS_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 时 `process.exit(对应码)`，其余错误关闭浏览器后延时重启

#### Scenario: 两个守护实现的重启间隔各自独立

- **WHEN** UI 体系的 pm 守护进程与 CLI 的 `daemon-main.mjs` 分别决定重启延迟
- **THEN** pm 守护进程 SHALL 使用硬编码的 2000ms，CLI 守护脚本 SHALL 使用 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms），二者互不影响

#### Scenario: CLI 已知码集合补齐 86 后行为不变

- **WHEN** CLI 侧枚举经收敛后包含 `LLM_UNAVAILABLE=86`
- **THEN** 因 `main.mjs` 不产出该码，CLI 守护的重启决策 SHALL 与迁移前逐条一致；仅当未来 CLI 确实以 86 退出时，才按「有意退出」透传而非重启
