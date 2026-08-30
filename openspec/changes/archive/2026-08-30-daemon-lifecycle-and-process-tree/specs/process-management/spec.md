## MODIFIED Requirements

### Requirement: worker 生命周期管理与基于退出码的自动重启

守护进程 SHALL 管理每个 worker 从启动、意外退出后自动重启、到被主动停止的完整状态机。启动请求 MUST 先按**幂等键**去重（已有同键任务在运行则返回既有任务，不派生新进程），随后派生进程并注入其身份与重启计数环境变量。

自本变更起，派生 MUST 使 task 自成一个可整体终止的进程组（平台相关实现见 `daemon-lifecycle`），停止 MUST 作用于整个进程组而非单个进程——worker 派生的浏览器不是守护进程的直接子进程，只杀 worker 会留下浏览器残骸。

worker `exit` 时是否重启 SHALL 由退出码决定：`noAutoRestartExitCodeSet` 初始为 `{0}` 并并入 `env.GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 中逗号分隔的码（该集合由共享协议包派生，见 `shared-protocol`），`shouldRestart = !noAutoRestartExitCodeSet.has(code)`。重启行为本身在本变更中不变。

#### Scenario: worker 意外退出后延迟自动重启

- **WHEN** worker 以不在 no-restart 集合内的退出码 `exit`，且未被标记为主动停止
- **THEN** 守护进程 SHALL 广播任务退出事件（标明将重启），延迟约 2000ms 后二次校验该任务确实既不在运行也未被标记停止，才以累加后的重启计数重新派生

#### Scenario: 终态退出码不触发重启

- **WHEN** worker 以 `0(NORMAL)` / `82(LOGIN_STATUS_INVALID)` / `85(PUPPETEER_IS_NOT_EXECUTABLE)` / `86(LLM_UNAVAILABLE)` 之一退出
- **THEN** 守护进程 SHALL 不重启该 worker；而 `81(COOKIE_INVALID)` / `83(ERR_INTERNET_DISCONNECTED)` / `84(ACCESS_IS_DENIED)` 及其它非 0 码仍会被重启

#### Scenario: 注入集合的来源改为派生后结果不变

- **WHEN** `run-common.ts` 从注册表派生该集合并注入
- **THEN** 注入值 SHALL 仍为 `82,85,86`（顺序不构成契约），守护进程的重启行为 SHALL 与该派生改造前逐条一致

#### Scenario: 停止作用于整个进程组

- **WHEN** 停止一个已派生浏览器的 worker
- **THEN** 该 worker 及其派生的浏览器与后代进程 SHALL 一并终止

### Requirement: stoppedWorkers 停止/重启竞态防护

停止操作 MUST 在第一步**无条件**打上「停止意图」标记，即使此刻目标任务信息已不存在，以此消除自动重启（延迟窗口）与主动停止两条异步路径之间的交错。守护进程 SHALL 保证一次停止只压制一次重启，标记由「下一次相关的 exit 处理」负责摘除，而不会永久禁止该任务未来再被启动。

自本变更起，「停止意图」标记 SHALL 以 task 的**实例身份**为准而非仅凭幂等键——同一幂等键在停止与重启之间可能已换了一个进程实例，仅凭键会误压制新实例。系统还 SHALL 保留协作式退出通道：任务可主动询问自己是否应当退出。

#### Scenario: 重启延迟期间收到 stop 取消重启

- **WHEN** worker 已 `exit` 并排定了延迟重启，但延迟期间停止请求到达并打上标记
- **THEN** 定时器到点的二次校验 SHALL 因标记为真而取消重启，转而清理标记并补发一条「已退出且不再重启」的事件

#### Scenario: stop 抢在 worker 入表之前

- **WHEN** 停止请求到达时目标任务尚未进入运行表（如 UI 抢跑）
- **THEN** 系统 SHALL 仍已把标记置上并直接广播断开事件返回，使未来任何以该身份 `exit` 的进程都不会被误重启

#### Scenario: 标记不误伤同键的新实例

- **WHEN** 某任务被停止后，用户以同一幂等键重新启动了一个新实例
- **THEN** 旧实例的停止标记 MUST NOT 压制新实例的自动重启

### Requirement: worker 侧回路——启动握手、退出探测、截图与孤儿自杀

worker 进程 SHALL 在启动后与守护进程建立连接并完成握手，周期性询问自身是否应当退出，按需上报运行截图，并在与守护进程失联时自行退出。

自本变更起，孤儿自杀的判据 SHALL 改为**与守护进程的连接断开**，MUST NOT 以「周期性检查父进程是否存活」作为唯一判据：父进程存活与守护进程可达不是同一件事（中间可能隔着别的进程），且轮询的发现延迟以秒计。周期性父进程检查 MAY 保留为兜底。worker 自行退出前 SHALL 关闭它派生的浏览器。

#### Scenario: worker 周期性探测退出并推送截图

- **WHEN** worker 的截图循环每轮（`PeriodPushCurrentPageScreenshotPlugin`，`SCREENSHOT_INTERVAL_MS = 2500`）先调用 `checkShouldExit()`
- **THEN** 若返回 `shouldExit` 为真，截图循环 SHALL 仅停止推送并 `return`（进程退出由主循环负责，不在截图循环内）；否则把当前页截成 jpeg/base64（quality 60、非全页）以 `worker-screenshot` 发给守护进程缓存进 `workerInfo.latestScreenshot`

#### Scenario: 守护进程转发前置检查步骤状态

- **WHEN** 守护进程收到 worker 发来的带 `step.id` 的 `worker-to-gui-message`
- **THEN** 守护进程 SHALL 先把 prerequisite 状态存进 `workerInfo.runtimeStorage.stepStatusMapByStepId` 再广播给 GUI，使 `get-status` 也能带出这些步骤状态

#### Scenario: 连接断开即自行退出

- **WHEN** worker 与守护进程之间的连接断开
- **THEN** worker SHALL 自行退出，并在退出前关闭其浏览器

#### Scenario: 协作式退出

- **WHEN** worker 周期性询问自身是否应当退出，而守护进程已将其标记为停止或已不再持有它
- **THEN** 守护进程 SHALL 回复应当退出，worker SHALL 据此收尾
