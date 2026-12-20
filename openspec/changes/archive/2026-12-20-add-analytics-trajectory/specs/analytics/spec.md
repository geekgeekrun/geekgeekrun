## ADDED Requirements

### Requirement: 跨进程遥测客户端与会话生命周期

项目 SHALL 提供 Node 端共享遥测客户端（位于 `packages/utils/analytics/`，ESM `.mjs` + `.d.mts`），供 `ui` 主进程、`daemon`、`worker` 与 `mcp-server` 共用同一套 GA4 Measurement Protocol 上报能力；渲染层继续经既有 `gtagRenderer` → 主进程 `gtag` IPC 转发。主进程既有 `gtag(name, params)` 公共签名 MUST 保持兼容，内部改为委托共享客户端。凭证解析 MUST 支持构建期注入（沿用 `VITE_APP_GTAG_MEASUREMENT_ID` / `VITE_APP_GTAG_API_SECRET`，由构建脚本生成到不入库的配置文件）与运行期环境变量 `GEEKGEEKRUN_GTAG_MEASUREMENT_ID` / `GEEKGEEKRUN_GTAG_API_SECRET` 覆盖；两者均缺失或为占位符时客户端 MUST 自动 no-op（不发起网络请求、不抛错），MUST NOT 在日志、事件参数或源码中输出 API Secret。

跨进程会话 MUST 通过运行时目录 `<runtime>/run/analytics-session.json` 共享：文件记录 `session_id` 与最近活动时间，所有进程读取并在 30 分钟 TTL 内复用同一 `session_id`，超时后创建新会话并原子写回；文件缺失/损坏时 MUST 生成新的会话标识而不是崩溃。每个事件 MUST 携带 `session_id`、`process_role`（`ui` / `daemon` / `worker` / `mcp`）、`app_version`、`platform`；独立助手/窗口模式附加 `ui_mode`。GA4 请求体 MUST 在事件级携带顶层 `timestamp_micros`（事件创建时的客户端时间，而非仅放在参数里），`client_id` MUST 使用缓存的 `machineId()`（失败时回落到运行时目录中持久化的随机匿名 ID，不得每次事件重新获取）。

生命周期事件 MUST 由对应进程上报：

| 事件 | 触发时机 | 参数（除公共参数外） |
|----|---------|------|
| `app_session_started` | 共享会话新建或过期后首次创建时，由创建该会话的进程上报一次 | `process_role`；`is_first_launch`: boolean；`first_seen_version`: string；`ui_mode`（ui 进程时） |
| `process_started` | 每个进程角色启动时（ui 主进程、daemon、worker、mcp） | `process_role`；`ui_mode`；`worker_mode`（worker 时）；`parent_role`（worker/mcp 时） |
| `process_exited` | 进程优雅退出、空转退出、MCP stdio 关闭或 worker 正常退出时 | `process_role`；`uptime_ms`: number；`exit_reason`: `'normal' \| 'idle' \| 'user_quit' \| 'fatal' \| 'signal'`；`ui_mode` / `worker_mode`（适用时） |
| `window_opened` | UI 窗口创建并显示时（主窗口与各模态/独立窗口） | `window_type`（`main` / `oobe` / `llm-config` / `cookie-assistant` / `browser-assistant` / `resume-editor` / `prompt-wizard` / `message-box` / `standalone:<mode>`）；`ui_mode` |
| `window_closed` | 对应窗口关闭时 | `window_type`；`duration_ms`: number；`ui_mode` |

首次启动标记 MUST 持久化在 `<runtime>/storage/analytics-first-launch-flag`（文件内容记录首次运行版本）；文件不存在时 `is_first_launch` 为 true 并在首次上报后写入，不随卸载重装以外的常规运行变化。`app_session_started`、`process_started`、`window_opened`、`process_exited`、`window_closed` MUST NOT 包含窗口标题中的用户内容、文件路径或 URL；窗口类型使用固定枚举。

#### Scenario: 多进程共享同一会话

- **WHEN** UI 主进程启动并创建新会话，随后拉起 daemon 并由 daemon 派生 worker
- **THEN** `app_session_started` 只上报一次（由创建会话的进程上报）
- **AND** UI、daemon、worker 上报的所有事件携带相同的 `session_id`，且各自带正确的 `process_role` / `worker_mode`

#### Scenario: 会话超时与损坏文件回落

- **WHEN** 距离上次活动超过 30 分钟后任意进程再次上报，或会话文件内容损坏
- **THEN** 客户端生成新的 `session_id` 并原子写回，`app_session_started` 再次上报
- **AND** 文件损坏不会导致进程异常或事件丢失

#### Scenario: 首次启动标记

- **WHEN** 全新安装首次启动 UI
- **THEN** `app_session_started` 的 `is_first_launch` 为 true 且 `first_seen_version` 为当前版本
- **AND** 写入首次启动标记后再次启动，`is_first_launch` 为 false 且 `first_seen_version` 保持首次写入的版本

#### Scenario: 凭证缺失时静默 no-op

- **WHEN** 构建产物与运行环境均未提供有效的 GA 凭证（或值为占位符）
- **THEN** 共享客户端不发起任何网络请求、不抛出异常，业务流程照常执行

### Requirement: 运行、LLM、MCP 与调度结果事件

跨进程结果事件 MUST 以匿名随机 `run_id`（每次任务启动生成，非数据库自增 ID）关联同一次运行；daemon MUST 通过环境变量 `GEEKGEEKRUN_RUN_ID` 把 `run_id` 传给其派生的 worker。所有结果事件 MUST NOT 包含职位名称/描述/公司名、聊天消息内容、简历内容、Prompt/正则文本、模型地址或密钥。

运行生命周期由 daemon 与领域代码共同上报：

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `run_started` | `TaskManagerService` 成功 spawn worker 并登记任务后（含自动重启产生的每次重启） | `run_id`；`worker_id`；`worker_mode`；`worker_kind`（`ui-worker` / `agent` / `scheduled` 等已知任务类型）；`trigger`: `'ui' \| 'mcp' \| 'schedule' \| 'restart' \| 'other'`；`restart_count`: number |
| `run_ended` | worker 进程退出且确定本次退出为终态或即将自动重启时 | `run_id`；`worker_id`；`worker_mode`；`status`: `'completed' \| 'failed' \| 'stopped' \| 'restarting' \| 'crashed'`；`exit_reason_code`；`duration_ms`: number；`restart_count`: number |
| `worker_restart_scheduled` | daemon 判定需要自动重启并安排 2 秒后重拉时 | `run_id`；`worker_id`；`worker_mode`；`restart_count`: number；`delay_ms`: number |
| `run_summary` | 自动开聊/模拟运行/已读不回等业务运行结束时，由持有统计的进程上报一次 | `run_id`；`worker_mode`；`jobs_scanned`；`jobs_matched`；`jobs_mismatched`；`jobs_unknown`；`chat_attempted`；`chat_started`；`chat_failed`；`marked_not_suit`；`llm_requests`；`llm_cache_hits`（均为 number） |
| `llm_request_finished` | `packages/utils/gpt-request.mjs` 的统一 `completes()` 出口每次模型请求结束时（成功或失败） | `purpose`: `'filter_list' \| 'filter_detail' \| 'filter_explain' \| 'prompt_build' \| 'prompt_polish' \| 'rules_generate' \| 'rnrr_chat' \| 'resume_parse' \| 'other'`；`ok`: boolean；`duration_ms`: number；`prompt_tokens` / `completion_tokens` / `total_tokens`（可得时为 number）；`cache_hit`: boolean；`error_code`（失败时归类）；`stream`: boolean |
| `mcp_tool_called` | `mcp-server` 每个 MCP 工具 handler 执行完成或抛错时 | `tool_name`（必须属于 `ALL_TOOL_NAMES`）；`ok`: boolean；`duration_ms`: number；`error_code`（失败时归类）；`write_enabled`: boolean |
| `schedule_changed` | 定时任务创建/更新/删除/启停成功后 | `action`: `'create' \| 'update' \| 'delete' \| 'toggle'`；`worker_mode`；`interval_minutes`: number；`enabled`: boolean |
| `schedule_triggered` | 定时任务到点触发 worker 启动时 | `worker_mode`；`interval_minutes`: number；`ok`: boolean；`error_code`（失败时归类） |

`status` 映射 MUST 统一在 daemon 侧按既有退出原因注册表判定：`NORMAL` → `completed`；`USER_STOPPED` → `stopped`；本次退出会触发自动重启（含崩溃循环熔断前）→ `restarting`；非可重启崩溃/信号终止/启动失败 → `crashed` 或 `failed`；`restarting` 时必须同时上报 `worker_restart_scheduled`。即使 worker 在写出 `run_summary` 前崩溃，`run_started` 与 `run_ended` MUST 成对存在，后续分析以 `run_ended` 判定失败。`run_summary` 缺失时分析方 MUST 按缺失处理而不是伪造 0 值。

#### Scenario: 运行生命周期可关联且覆盖崩溃

- **WHEN** UI 触发自动开聊，daemon 派生 worker，worker 中途崩溃并被自动重启，最终用户停止任务
- **THEN** 事件序列包含同一 `run_id` 的 `run_started`、`run_ended`（`status: 'restarting'`）、`worker_restart_scheduled`、重启后的 `run_started`（`trigger: 'restart'`、`restart_count: 1`）以及用户停止后的 `run_ended`（`status: 'stopped'`）
- **AND** 崩溃的 worker 未上报 `run_summary` 时，仅出现生命周期事件，不出现伪造的计数事件

#### Scenario: 运行汇总只含计数

- **WHEN** 一次模拟运行结束并上报 `run_summary`
- **THEN** 参数包含约定计数字段，且不包含任何职位内容、公司名、Prompt 或聊天文本

#### Scenario: LLM 请求统一出口上报

- **WHEN** 任意调用方通过 `completes()` 发起一次筛选列表判定请求并成功返回 usage
- **THEN** 上报一条 `llm_request_finished`，带正确的 `purpose`（由调用方传入）、`ok: true`、`duration_ms`、token 计数与 `cache_hit` 标记
- **AND** 请求抛错时上报 `ok: false` 与归类后的 `error_code`，不包含模型原始响应或密钥

#### Scenario: MCP 工具调用与定时任务事件

- **WHEN** Agent 调用 MCP 的 `start_task` 工具成功，同时一个已启用的定时任务到点触发
- **THEN** 分别上报 `mcp_tool_called`（`tool_name: 'start_task'`、`ok: true`、耗时）与 `schedule_triggered`（含 `worker_mode` 与 `ok`）

### Requirement: 可靠投递、时间顺序与优雅退出 flush

共享客户端 MUST 以批量方式向 GA4 Measurement Protocol 发送事件（默认每批最多 25 条或 2 秒触发一次，可配置），并在内存队列之外将未确认事件持久化到 `<runtime>/analytics/queue/`（JSONL 或等价格式）；发送失败（网络错误、HTTP 5xx/429）MUST 指数退避重试并在下次启动时继续投递；HTTP 4xx（凭证/格式错误）MUST 丢弃该批并记录不含凭证的分类日志，避免阻塞队列。队列 MUST 有容量上限（默认 2000 条），超限时丢弃最旧事件并记录丢弃计数，MUST NOT 无限增长或阻塞主流程。

每条事件 MUST 在创建时冻结 `timestamp_micros`（微秒，UTC Unix 时间）并随事件一起持久化；同一批次中每条事件保留各自时间戳，不得用发送时间覆盖。所有优雅退出路径 MUST 触发有界 flush（默认最长 1 秒）后再结束：UI `before-quit`/`will-quit`（含 OOBE 退出等待沿用现有短超时）、daemon 关闭/空转退出、worker 正常退出、MCP `onclose`/退出处理；超出等待时间的剩余事件保留在持久化队列中，由下次进程启动补发。非优雅崩溃 MUST NOT 丢失已落盘事件。

#### Scenario: 离线队列在下次启动补发

- **WHEN** 某次运行中 GA 端点不可达，期间产生了若干事件后进程正常退出
- **THEN** 未发送事件保留在持久化队列中且顺序与原始 `timestamp_micros` 一致
- **AND** 下次进程启动后按原始时间戳批量补发并清理已确认项

#### Scenario: 优雅退出前 flush

- **WHEN** 用户退出 UI 或 daemon 因空转关闭
- **THEN** 进程在退出前等待至多 1 秒尝试发送剩余队列，发送失败也不阻塞退出
- **AND** 事件失败的异常不会影响窗口关闭、业务返回或进程退出码

#### Scenario: 时间顺序不因网络延迟改变

- **WHEN** 一条事件延迟 5 秒才被发送
- **THEN** 该事件在 GA4 请求中使用创建时的 `timestamp_micros`，与其他事件的相对顺序保持一致

### Requirement: 全局错误上报

桌面 UI 与各 Node 进程 MUST 捕获未处理错误并上报归类后的 `client_error` 事件，MUST NOT 上报原始 `Error.message`、堆栈、源码片段或请求 URL：

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `client_error` | 渲染层 `window.onerror` / `window.addEventListener('error')` / `unhandledrejection`；UI 主进程、daemon、worker、mcp 的 `uncaughtException` / `unhandledRejection`；daemon 观察到 worker 非正常退出且无上报原因时 | `process_role`；`error_source`: `'renderer' \| 'main' \| 'daemon' \| 'worker' \| 'mcp'`；`error_code`: 归类枚举（`network` / `llm_config` / `llm_request` / `browser_launch` / `ffi` / `unknown` 等固定集合，按模块补充）；`fatal`: boolean；`worker_mode` / `ui_mode`（适用时）；`run_id`（worker 崩溃时，与 `run_ended` 关联） |

错误归类 MUST 由纯函数完成并可由单测覆盖；`client_error` 的 `fatal` 指该错误会终止当前进程/任务（如主进程未捕获异常、worker 崩溃），非致命渲染层错误为 false。上报错误本身 MUST 不得再次触发错误上报，避免递归风暴（客户端内部错误只写本地日志）。

#### Scenario: 渲染层未处理异常

- **WHEN** 渲染进程抛出未捕获异常或未处理的 Promise rejection
- **THEN** 上报 `client_error`，`process_role: 'ui'`、`error_source: 'renderer'`、`fatal: false`、`error_code` 为归类值
- **AND** 参数中不包含异常消息、堆栈、URL 或用户内容

#### Scenario: worker 崩溃被 daemon 捕获

- **WHEN** worker 被信号杀死且未上报退出原因
- **THEN** daemon 上报 `client_error`（`process_role: 'daemon'`、`error_source: 'worker'`、`fatal: true`、`worker_mode`）并与相应 `run_ended` 关联同一个 `run_id`

#### Scenario: 错误上报不递归

- **WHEN** 发送 `client_error` 的请求自身抛错
- **THEN** 只写本地日志（不含用户内容/凭证），不再产生新的事件或无限重试

### Requirement: 配置状态快照与用户属性

UI MUST 在配置加载完成进入就绪态后，以及用户成功保存配置后（同一状态变化去重后）上报 `app_state_snapshot`，用于按配置分群；参数 MUST 只包含白名单内的布尔/计数/枚举，MUST NOT 包含任何自由文本、正则、Prompt、公司名、城市名列表、模型地址或密钥：

| 事件 | 触发时机 | 参数（白名单） |
|----|---------|----------------|
| `app_state_snapshot` | UI 配置加载完成（`ui_ready` 之后）与配置保存成功后；与上一次快照的字段完全相同时不重复上报 | `match_type`: `'regex' \| 'ai'`；`llm_configured`: boolean；`llm_model_count`: number；`enabled_resume_count`: number；`job_source_enabled_count`: number；`salary_type_count`: number；`work_exp_count`: number；`city_count`: number；`active_time_range`: number；`use_resume_for_ai`: boolean；`job_filter_list_batch_size`: number；`sage_time_enabled`: boolean；`dingtalk_enabled`: boolean；`schedule_count`: number；`oobe_completed`: boolean；`has_expect_company`: boolean；`has_expect_job_name_regex`: boolean；`has_expect_job_type_regex`: boolean；`has_expect_job_desc_regex`: boolean；`has_block_company_regex`: boolean |

所有共享客户端上报的事件 MUST 在 GA4 请求的 `user_properties` 中携带 `app_version`、`os_platform` 与 `ui_mode`（无 ui_mode 的进程省略）；首次启动标记写入的版本号作为 `first_seen_version` 用户属性上报，支持按首次使用版本做队列分析。

#### Scenario: 配置快照去重且脱敏

- **WHEN** UI 加载完配置后进入主面板，随后用户仅修改薪资下限并保存
- **THEN** 首次加载后上报一次 `app_state_snapshot`；保存后字段集合变化时再上报一次
- **AND** 快照参数只包含白名单字段，不包含正则文本、Prompt、城市/公司名称、模型地址或密钥
- **AND** 若保存后的白名单字段与上次快照完全相同，则不再重复上报

#### Scenario: 用户属性随事件上报

- **WHEN** 首次启动的 UI 上报任意事件
- **THEN** 请求体 `user_properties` 包含 `app_version`、`os_platform`、`ui_mode`，且事件参数包含与首次启动标记一致的 `first_seen_version`

### Requirement: 事件注册表与既有事件敏感参数治理

项目 MUST 提供共享事件注册表（`packages/utils/analytics/events.mjs` 或其等价模块），登记本变更新增的全部跨进程事件以及既有桌面端事件的名称、参数白名单、必填字段与 schema 版本；共享客户端发送前 MUST 按注册表校验并剔除未登记参数（开发/测试环境对未登记参数发出断言失败，生产环境剔除并记本地日志）。所有事件名 MUST 为 `snake_case`，`gtag` 与共享客户端 MUST NOT 接受未登记的任意新事件名（测试中用注册表扫描源码断言）。

既有事件 MUST 保留事件名与触发语义；后续规范可按需为既有事件追加非敏感标量/枚举字段（例如求职平台标识 `recruitPlatform`），此类字段不涉及敏感内容清理且 MUST 为有限枚举。以下敏感/不稳定参数 MUST 清理并按安全替代参数替换：

- `save_config_clicked` / `save_config_and_launch_clicked`：移除 `expect_job_name_reg_exp_str`、`expect_job_type_reg_exp_str`、`expect_job_desc_reg_exp_str` 原文，改为布尔字段 `has_expect_job_name_regex` / `has_expect_job_type_regex` / `has_expect_job_desc_regex` 与 `expect_companies_count` 等计数；
- `valid_reg_exp_for_*` / `invalid_reg_exp_for_*`（expect_job_name / expect_job_type / expect_job_desc / bcn）：移除 `v` 中的正则原文，仅保留事件名表达的有效/无效结果，可附加 `length_bucket`（如 `'0' \| '1-20' \| '21-100' \| '>100'`）而不上报内容；
- 新增事件与改造调用点 MUST 使用注册表常量或经单测覆盖，防止再次引入自由文本参数。

#### Scenario: 注册表校验拦截未登记事件与参数

- **WHEN** 某调用点上报未登记的事件名或传入注册表之外的参数
- **THEN** 开发/测试环境断言失败；生产环境该未登记参数被剔除且事件仍按已登记字段发送，不影响业务流程

#### Scenario: 旧事件敏感参数清理

- **WHEN** 用户点击「仅保存配置」或触发一次新开聊/标记不合适
- **THEN** 对应事件仍以原事件名上报且包含安全替代字段
- **AND** 事件参数中不再出现正则原文

#### Scenario: 事件名契约

- **WHEN** 运行注册表单测与静态扫描
- **THEN** 所有登记事件名均为 `snake_case`、无重复、schema 定义完整，且源码中的 gtag/客户端调用均能在注册表中找到对应事件
