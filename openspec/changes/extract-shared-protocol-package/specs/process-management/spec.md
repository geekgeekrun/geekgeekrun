## MODIFIED Requirements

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
