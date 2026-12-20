## MODIFIED Requirements

### Requirement: worker 生命周期管理与基于退出码的自动重启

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
