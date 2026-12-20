# process-management Specification

## Purpose
Electron 形态下的进程编排：同一可执行文件按 `--mode` 自我 spawn 出 UI、守护与 worker
三种角色，守护负责 worker 的拉起、心跳与基于退出原因的重启，并处理停止/重启竞态与
孤儿进程自清理；UI 主进程则把守护广播转发给渲染进程。

## Requirements

### Requirement: Electron 三进程模型（UI / 守护 / worker）

系统 SHALL 通过同一可执行文件（`process.argv[0]`）派生三种进程角色：UI 进程（默认分支，`GEEKGEEKRUN_PROCESS_ROLE = 'ui'`）、守护进程、以及承载 Playwright 浏览器自动化的 worker 进程。UI 进程 SHALL 先 `launchDaemon()` 再 `openSettingWindow()`；worker 进程 MUST 通过守护进程把状态回传 UI。

守护进程 MUST 以非图形的 Node 模式启动（`ELECTRON_RUN_AS_NODE`），直接运行守护进程包自己的入口，MUST NOT 经界面主入口的 `--mode=launchDaemon` 分支启动。worker 进程 SHALL 继续以 `--mode=<worker 模式>` 的普通 Electron 子进程启动，其派生方式、退出语义与生命周期不因守护进程的运行时改变而改变。只有守护进程使用 Node 模式；界面进程与 worker 进程 MUST NOT 使用。

#### Scenario: UI 进程启动时拉起守护进程

- **WHEN** UI 进程调用 `launchDaemon()`，且 `connectToDaemon()` 失败
- **THEN** 系统 SHALL 以 `spawn(process.argv[0], [守护进程入口], { detached, stdio: [..., 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })` 拉起守护进程，并通过锁文件与 `/healthz` 轮询确认就绪（总时限不少于 30 秒）
- **AND** 若等待超时，系统 SHALL 终止本次派生的进程、清理可能残留的陈旧锁，并重试一次

#### Scenario: 用户点击开始自动开聊触发 worker spawn

- **WHEN** 用户点击「开始自动开聊」，UI 侧 `runCommon({ mode })` 向守护进程发送 `start-worker`
- **THEN** 守护进程 SHALL 以 `spawn(process.argv[0], ['--mode=...Main', '--run-record-id', ...])` 启动独立 Electron worker 子进程，worker 反向 `connectToDaemon()` 并发 `ping`

#### Scenario: worker 使用 Playwright 浏览器自动化

- **WHEN** 检查 worker 的浏览器启动与页面操作实现
- **THEN** 自动开聊与已读不回 worker SHALL 使用 Playwright 基座
- **AND** MUST NOT 依赖 `initPuppeteer()`、`puppeteer.launch` 或 `PUPPETEER_EXECUTABLE_PATH`

### Requirement: worker 生命周期管理与基于退出原因的自动重启

守护进程 SHALL 管理每个任务从启动、意外退出后自动重启、到被主动停止的完整状态机。启动请求 MUST 先按幂等键去重，随后派生进程（使其自成可整体终止的进程组，见 `daemon-lifecycle`）并注入其身份与重启计数。

是否重启 SHALL **仅**由退出原因决定（见 `daemon-service` 与 `shared-protocol`）。自本变更起，按数字退出码判定或反查的兼容路径整条移除：`GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 环境变量不再被注入也不再被解析，任务的退出码只表达成功或失败两种状态，MUST NOT 再承载任何原因信息。

#### Scenario: 终态退出码不触发重启

- **WHEN** 任务上报了一个不可重启的原因后退出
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

- **WHEN** 检查任务派生时注入的环境变量
- **THEN** 其中 MUST NOT 再出现 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`——该变量的注入与解析已随数字退出码兼容层一并移除，重启判定完全由退出原因决定

#### Scenario: 退出码不再表达原因

- **WHEN** 任务以非零退出码退出但未上报任何原因
- **THEN** 守护进程 SHALL 按未上报崩溃处置，MUST NOT 尝试从退出码反查原因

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

### Requirement: CLI 链路的守护重启策略（独立于 UI 守护进程）

纯 CLI 链路 SHALL 由 `daemon-main.mjs` 守护 `main.mjs`，且这是一套独立于 UI 守护进程的实现。

自本变更起，CLI 守护同样 SHALL 以**退出原因**而非退出码作为判据：子进程以**有意退出**的原因结束时不重启、直接以统一退出码结束；否则视为未捕获的内部错误，等待 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms）后重启。「是否为有意退出」以共享协议包的注册表为准（见 `shared-protocol`）。

CLI 与 UI 两条链路对同一个原因的处置**本就不同、且继续不同**：CLI 问的是「子进程是不是有意退出」，UI 问的是「这个原因该不该重启」。因此 `COOKIE_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 在 CLI 下不重启、在 UI 下会被重启，这一差异 SHALL 保持不变。

#### Scenario: main.mjs 内层按错误消息映射为退出码

- **WHEN** `main.mjs` 的 `while (true)` 捕获 `mainLoop` 抛错
- **THEN** 系统 SHALL 在错误消息匹配到 `LOGIN_STATUS_INVALID` / `ERR_INTERNET_DISCONNECTED` / `ACCESS_IS_DENIED` 时上报对应原因并以统一退出码退出，其余错误关闭浏览器后延时重启

#### Scenario: 两个守护实现的重启间隔各自独立

- **WHEN** UI 体系的守护进程与 CLI 的 `daemon-main.mjs` 分别决定重启延迟
- **THEN** UI 守护进程 SHALL 使用硬编码的 2000ms，CLI 守护脚本 SHALL 使用 `MAIN_BOSSGEEKGO_RERUN_INTERVAL`（默认 5000ms），二者互不影响

#### Scenario: CLI 已知码集合补齐 86 后行为不变

- **WHEN** CLI 侧判定某次退出是否为有意退出
- **THEN** 判据取自同一份注册表（含 `LLM_UNAVAILABLE`）；因 `main.mjs` 不产出该原因，CLI 守护的重启决策 SHALL 与收敛前逐条一致

#### Scenario: CLI 已知原因集合与 UI 一致

- **WHEN** CLI 侧判定某个原因是否为有意退出
- **THEN** 判据 SHALL 与 UI 侧取自同一份注册表，MUST NOT 各自维护

### Requirement: 守护进程的 Node 模式与子进程环境隔离

守护进程 MUST 能在不依赖 Electron 主进程 API（`app` / `dialog` / `ipcMain` / `BrowserWindow` 等）的情况下完成全部启动步骤：取得单例锁、监听回环端口、写锁文件并提供 `/healthz`。

守护进程在启动后 MUST 立即从**自身**环境变量中移除 `ELECTRON_RUN_AS_NODE`，再派生任何子进程。派生界面进程（消息框、助手窗口）与 worker 时，子进程 MUST NOT 继承 Node 模式，仍以普通 Electron 进程启动。若将来有个别子进程需要 Node 语义，MUST 由该派生点显式声明，MUST NOT 依赖继承。

守护进程写入锁文件与通过 `/healthz` 暴露的版本号 SHALL 与拉起它的界面应用版本一致，不得因入口切换回退为守护进程包自身的版本号。

#### Scenario: 守护进程不依赖 Electron 主进程 API

- **WHEN** 以 `ELECTRON_RUN_AS_NODE=1` 启动守护进程入口
- **THEN** 守护进程 SHALL 完成锁文件写入、端口监听与 `/healthz` 响应，启动路径中 MUST NOT 出现对 Electron 主进程 API 的调用

#### Scenario: 界面子进程不继承 Node 模式

- **WHEN** 守护进程为界面请求派生消息框或独立助手窗口
- **THEN** 子进程 MUST NOT 带有 `ELECTRON_RUN_AS_NODE`，并 SHALL 以普通 Electron 进程创建窗口

#### Scenario: worker 不继承 Node 模式

- **WHEN** 守护进程派生自动开聊或已读不回 worker
- **THEN** 子进程 MUST NOT 带有 `ELECTRON_RUN_AS_NODE`，worker 的运行时行为与本次变更前一致

#### Scenario: 版本号与界面一致

- **WHEN** 界面以 `ELECTRON_RUN_AS_NODE` 拉起守护进程并完成就绪
- **THEN** 锁文件与 `/healthz` 中的版本号 SHALL 等于界面应用版本

#### Scenario: Node 模式不可用时显式失败

- **WHEN** 当前可执行文件因构建配置（如 `RunAsNode` fuse 被关闭）无法进入 Node 模式
- **THEN** 系统 MUST NOT 把它当作守护进程已就绪；拉起方 SHALL 在 30 秒时限内超时、清理本次派生的进程与陈旧锁，并向用户报告启动失败
