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

### Requirement: worker 生命周期管理与基于退出原因的自动重启

守护进程 SHALL 管理每个 worker 从启动、意外退出后自动重启、到被主动停止的完整状态机。启动请求 MUST 先按**幂等键**去重（已有同键任务在运行则返回既有任务，不派生新进程），随后派生进程并注入其身份与重启计数环境变量。派生 MUST 使 task 自成一个可整体终止的进程组，停止 MUST 作用于整个进程组（见 `daemon-lifecycle`）。

自本变更起，**是否重启 SHALL 由退出原因决定，而非退出码**：守护进程取本次退出的原因（来自任务上报或守护进程合成，见 `daemon-service`），以「该原因是否可重启」为判据（判定规则见 `shared-protocol`，**未登记的原因一律视为可重启**）。

任务退出时 SHALL 使用统一的退出码——成功为 0、失败为 1，MUST NOT 再以退出码承载失败原因。`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 与「按数字退出码反查原因」保留为**兼容路径**，仅用于尚未改造完的调用方，标记为待移除。

#### Scenario: 终态退出码不触发重启

- **WHEN** 任务上报了一个不可重启的原因（如登录状态失效、找不到可用浏览器、无可用模型）后退出
- **THEN** 守护进程 SHALL 不重启该任务

#### Scenario: 未登记的原因触发重启

- **WHEN** 任务上报了一个注册表中不存在的原因后退出
- **THEN** 守护进程 SHALL 重启该任务，并累加其重启计数

#### Scenario: worker 意外退出后延迟自动重启

- **WHEN** 任务以可重启的原因退出，且未被标记为主动停止
- **THEN** 守护进程 SHALL 广播任务退出事件（标明将重启），延迟约 2000ms 后二次校验该任务确实既不在运行也未被标记停止，才以累加后的重启计数重新派生

#### Scenario: 停止作用于整个进程组

- **WHEN** 停止一个已派生浏览器的 worker
- **THEN** 该 worker 及其派生的浏览器与后代进程 SHALL 一并终止

#### Scenario: 注入集合的来源改为派生后结果不变

- **WHEN** 任务派生时不再注入 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`（重启判据已改为退出原因）
- **THEN** 守护进程对该变量的解析 SHALL 保留为兼容路径：若外部仍注入，其解析结果与本变更前一致；未注入时该路径不生效，重启判定完全由退出原因决定

#### Scenario: 兼容路径——未上报且以旧数字码退出

- **WHEN** 一个尚未改造的任务未上报原因、以旧数字退出码退出
- **THEN** 守护进程 SHALL 按旧数字码反查原因并据此判定重启，行为与本变更前一致

### Requirement: stoppedWorkers 停止/重启竞态防护

`stopWorker` MUST 在第一行**无条件** `stoppedWorkers.add(workerId)`，即使此刻 `workerInfo` 已不存在，以此作为"停止意图"标记消除自动重启（2 秒延迟）与主动停止两条异步路径之间的交错窗口。守护进程 SHALL 保证一次停止只压制一次重启，标记由"下一次相关的 exit 处理"负责摘除，而不会永久禁止该 workerId 未来再被启动。

自本变更起，「停止意图」标记 SHALL 以 task 的**实例身份**为准而非仅凭幂等键——同一幂等键在停止与重启之间可能已换了一个进程实例，仅凭键会误压制新实例。系统还 SHALL 保留协作式退出通道：任务可主动询问自己是否应当退出。守护进程通过该通道（`check-should-exit` 由 worker 周期性发送，守护进程回 `shouldExit = stoppedWorkers.has(instanceId) || !workers.has(instanceId)`）响应。

#### Scenario: 重启延迟期间收到 stop 取消重启

- **WHEN** worker 已 `exit` 并排定了 2000ms 后的重启，但延迟期间 `stop-worker` 到达并打上 `stoppedWorkers` 标记
- **THEN** 定时器到点的二次校验 SHALL 因标记为真而取消重启，转而清理标记并补发一条 `worker-exited{restarting:false}`

#### Scenario: stop 抢在 worker 入表之前

- **WHEN** `stop-worker` 到达时目标 worker 尚未在 `workers` 表中（如 UI 抢跑）
- **THEN** `stopWorker` SHALL 仍已把标记置上并直接广播 `worker-disconnected` 返回，使未来任何以该 id `exit` 的进程都不会被误重启

#### Scenario: 标记不误伤同键的新实例

- **WHEN** 某任务被停止后，用户以同一幂等键重新启动了一个新实例
- **THEN** 旧实例的停止标记 MUST NOT 压制新实例的自动重启

### Requirement: 客户端连接与 _callbackUuid 请求-响应配对

UI 主进程与 worker 进程 SHALL 复用 `connect-to-daemon.ts` 连接同一守护进程，并在面向流的单向 JSONL 之上实现基于 `_callbackUuid` 的请求—响应配对。`sendToDaemon(message, { needCallback, timeout })` MUST 为每条消息生成 `_callbackUuid = randomUUID()` 并随消息体写出；当 `needCallback` 为真时把 `{resolve, reject}` 以该 UUID 为键存入模块级 `waitForCallbackTaskMap` 并返回 Promise。守护进程主动广播（`broadcastToGUI`）的消息 SHALL 使用 `_callbackUuid = null`，从而不会误触发任何等待中的 Promise。

#### Scenario: 守护进程响应回填 UUID 触发 resolve

- **WHEN** 守护进程 `sendResponse` 把原样的 `_callbackUuid` 回填到响应里发回客户端
- **THEN** 客户端 SHALL 据此在 `waitForCallbackTaskMap` 中命中条目并 `resolve`/`reject`，然后删除该条目

#### Scenario: 广播消息不匹配任何挂起 Promise

- **WHEN** 客户端收到 `_callbackUuid` 为 `null` 的广播消息（如 `worker-to-gui-message`、`worker-exited`、`status`）
- **THEN** 系统 SHALL 仅经 `daemonEE.emit('message')` 派发给监听者，不匹配 `waitForCallbackTaskMap` 中任何条目

### Requirement: worker 侧回路——启动握手、退出探测、截图与孤儿自杀

被守护进程 spawn 的 worker SHALL 通过反向连接守护进程形成一条独立回路，用于宣告就绪、探测是否应退出、推送页面截图、以及在与守护进程失联时自我了断。worker MUST 在启动时依次 `initPublicIpc()`、`connectToDaemon()`、发 `ping`（带回调），再发 `worker-to-gui-message` 上报 `prerequisite-step-by-step-check`（`step.id='worker-launch'`，`status='fulfilled'`）后进入主流程。

自本变更起，孤儿自杀的判据 SHALL 改为**与守护进程的连接断开**，MUST NOT 以「周期性检查父进程是否存活」作为唯一判据：父进程存活与守护进程可达不是同一件事（中间可能隔着别的进程），且轮询的发现延迟以秒计。周期性父进程检查 MAY 保留为兜底。worker 自行退出前 SHALL 关闭它派生的浏览器。

#### Scenario: worker 周期性探测退出并推送截图

- **WHEN** worker 的截图循环每轮（`PeriodPushCurrentPageScreenshotPlugin`，`SCREENSHOT_INTERVAL_MS = 2500`）先调用 `checkShouldExit()`
- **THEN** 若返回 `shouldExit` 为真，截图循环 SHALL 仅停止推送并 `return`（`app.exit()` 由主循环负责，不在截图循环内）；否则把当前页截成 jpeg/base64（quality 60、非全页）以 `worker-screenshot` 发给守护进程缓存进 `workerInfo.latestScreenshot`

#### Scenario: 守护进程转发前置检查步骤状态

- **WHEN** 守护进程收到 worker 发来的带 `step.id` 的 `worker-to-gui-message`
- **THEN** 守护进程 SHALL 先把 prerequisite 状态存进 `workerInfo.runtimeStorage.stepStatusMapByStepId` 再广播给 GUI，使 `get-status` 也能带出这些步骤状态

#### Scenario: 连接断开即自行退出

- **WHEN** worker 与守护进程之间的连接断开
- **THEN** worker SHALL 自行退出，并在退出前关闭其浏览器

#### Scenario: 协作式退出

- **WHEN** worker 周期性询问自身是否应当退出，而守护进程已将其标记为停止或已不再持有它
- **THEN** 守护进程 SHALL 回复应当退出，worker SHALL 据此收尾

### Requirement: UI 主进程 ↔ 渲染进程 IPC 与守护广播转发桥

渲染进程 SHALL 通过预加载脚本用 `contextBridge.exposeInMainWorld` 暴露的 `window.electron`（`@electron-toolkit/preload` 的 `electronAPI`）与主进程通信，`window.electron.ipcRenderer.invoke/on` 为控制面通道。主进程 SHALL 用 `initPublicIpc()` 注册与角色无关的公共通道，并在设置窗口就绪后追加 `initIpc()` 注册进程管理通道（`run-geek-auto-start-chat-with-boss`、`stop-geek-auto-start-chat-with-boss`、`get-task-manager-list`、`stop-task` 等）。主进程 MUST 把守护进程到达的广播转推给界面，并在设置窗口启动时把自己登记为 GUI 客户端。

自本变更起，主进程 MUST NOT 再承担**数据查询**的中转：数据读取由渲染层经客户端 SDK 直连守护进程完成（见 `daemon-service`）。预加载脚本 SHALL 向渲染层注入守护进程的访问端点与令牌；渲染层 MUST NOT 自行读取锁文件——发现服务地址是主进程的职责。

#### Scenario: 渲染进程发起启动任务

- **WHEN** 渲染进程 `ipcRenderer.invoke('run-geek-auto-start-chat-with-boss')`
- **THEN** 主进程 SHALL 调用 `runCommon({mode:'geekAutoStartChatWithBossMain'})` 向守护进程发起启动，并把任务消息与退出事件转发给渲染进程

#### Scenario: 停止任务经 worker-exited 后发送 stop-worker

- **WHEN** 渲染进程调用 `stop-geek-auto-start-chat-with-boss`
- **THEN** 主进程 SHALL 等任务退出事件后向守护进程发起停止，并正确解绑监听器

#### Scenario: 数据查询不经主进程

- **WHEN** 渲染层需要展示开聊记录、职位库等数据
- **THEN** 它 SHALL 经客户端 SDK 直接请求守护进程，主进程 MUST NOT 出现在该调用链上

### Requirement: CLI 链路的守护重启策略（独立于 UI pm 守护进程）

纯 CLI 链路 SHALL 由 `daemon-main.mjs` 守护 `main.mjs`，且这是一套独立于 UI 体系 `packages/pm/daemon.js` 的实现。

自本变更起，CLI 守护同样 SHALL 以**退出原因**而非退出码作为判据：子进程以**有意退出**的原因结束时不重启、直接以统一退出码结束；否则视为未捕获的内部错误，等待 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms）后重启。「是否为有意退出」以共享协议包的注册表为准（见 `shared-protocol`）。

CLI 与 UI 两条链路对同一个原因的处置**本就不同、且继续不同**：CLI 问的是「子进程是不是有意退出」，UI 问的是「这个原因该不该重启」。因此 `COOKIE_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 在 CLI 下不重启、在 UI 下会被重启，这一差异 SHALL 保持不变。

#### Scenario: main.mjs 内层按错误消息映射为退出码

- **WHEN** `main.mjs` 的 `while (true)` 捕获 `mainLoop` 抛错
- **THEN** 系统 SHALL 在错误消息匹配到 `LOGIN_STATUS_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 时上报对应原因并以统一退出码退出，其余错误关闭浏览器后延时重启

#### Scenario: 两个守护实现的重启间隔各自独立

- **WHEN** UI 体系的 pm 守护进程与 CLI 的 `daemon-main.mjs` 分别决定重启延迟
- **THEN** pm 守护进程 SHALL 使用硬编码的 2000ms，CLI 守护脚本 SHALL 使用 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms），二者互不影响

#### Scenario: CLI 已知码集合补齐 86 后行为不变

- **WHEN** CLI 侧判定某次退出是否为有意退出
- **THEN** 判据取自同一份注册表（含 `LLM_UNAVAILABLE`）；因 `main.mjs` 不产出该原因，CLI 守护的重启决策 SHALL 与收敛前逐条一致

#### Scenario: CLI 已知原因集合与 UI 一致

- **WHEN** CLI 侧判定某个原因是否为有意退出
- **THEN** 判据 SHALL 与 UI 侧取自同一份注册表，MUST NOT 各自维护
