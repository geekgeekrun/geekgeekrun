## Context

`add-feature-analytics` 已归档，主 spec [`openspec/specs/analytics/spec.md`](../../specs/analytics/spec.md) 定义了桌面端（UI 主进程 + 渲染层）的埋点约定与 74 个新事件。当前实现的限制（均已核对源码）：

- `packages/ui/src/main/utils/gtag/Analytics.ts` 是唯一上报实现：`client_id = machineId()`（每条事件调用一次）、`session_id` 存于模块级 `sessionData`、单条 `fetch` 到 GA4 `mp/collect`、`try/catch` 吞错、公共参数里的 `t` 只是普通事件参数；凭证由 `electron.vite.config.ts` 的 `unplugin-replace` 把 `<measurement_id>/<api_secret>` 替换为 `VITE_APP_GTAG_*`，只覆盖 `Analytics.ts`。
- 渲染层经 `gtagRenderer` → `gtag` IPC → 主进程；`packages/daemon/src`、`packages/mcp-server/src`、`packages/geek-auto-start-chat-with-boss/*.mjs`、`packages/utils/*.mjs` 无任何 `gtag` 引用。
- `TaskManagerService`（`packages/daemon/src/tasks/task-manager.service.ts`）负责 worker spawn、退出原因判定、`worker-exited` 广播、自动重启与 `worker-exit` 退出报告；`ScheduleService`、`mcp-server/src/tools/index.ts` 分别承载定时任务与 MCP 工具。
- `packages/utils/gpt-request.mjs` 的 `completes()` 是所有 LLM 调用的统一出口；`llm-job-filter-cache.mjs` 在命中缓存时跳过模型请求。
- `packages/protocol` 已定义退出原因注册表 `exit-reasons.mjs`、worker 模式 `worker-modes.mjs` 与 UI 模式；`packages/utils/runtime-dir.mjs` 提供 `GEEKGEEKRUN_HOME` 运行时目录。
- 既有事件中存在敏感参数：`save_config_clicked`/`save_config_and_launch_clicked` 带正则原文，`valid/invalid_reg_exp_for_*` 带正则 `v`。

## Goals / Non-Goals

**Goals:**

- 用一套共享 Node 客户端让 UI 主进程、daemon、worker、MCP 都能上报，且所有事件能按同一匿名用户、同一会话、同一 `run_id` 串起来。
- 补齐“运行结果、LLM 调用、MCP/定时任务、进程与窗口生命周期、全局错误、配置快照”六类事件，足以支撑用户轨迹还原与行为统计。
- 用持久化队列、批量发送、顶层 `timestamp_micros` 与有界 flush 提升轨迹完整性与顺序可信度；凭证缺失时安全 no-op。
- 建立共享事件注册表并清理既有敏感参数，同时保持旧事件名与业务触发语义不变。

**Non-Goals:**

- 不替换 GA4；不新增服务端组件或自建分析平台。
- 不做 GA4 报表/看板定义、不实现应用内“用户轨迹可视化”。
- 不引入用户身份（账号/邮箱）标识，不跨设备识别用户；不新增用户协议/同意 UI。
- 不要求完全捕获“崩溃瞬间”的内存事件（只能保证已落盘事件下次补发）。

## Decisions

### D1 共享遥测客户端放在 `packages/utils/analytics/`

新增无构建依赖的 ESM 包目录 `packages/utils/analytics/`：

- `client.mjs`：`createAnalyticsClient({ transport, now, runtimeDir, env })` + 默认单例；暴露 `track(name, params)`、`flush({ timeoutMs })`、`configure`、`shutdown`；内部完成事件注册表校验、公共参数合并、`timestamp_micros` 冻结、会话、队列、批量发送与重试。
- `transport.mjs`：GA4 Measurement Protocol 请求体构造与 `fetch` 发送；测试/验收可注入假 transport（避免真实出网）。
- `session.mjs`：会话文件与首次启动标记。
- `events.mjs`：事件注册表（见 D8）。
- `credentials.generated.json`（gitignore）：构建期生成；运行时优先读环境变量。

UI 主进程 `utils/gtag/index.ts` 保持 `gtag(name, params)` 签名（含 `-`→`_`、公共参数、debug 端点行为），改为委托共享客户端；渲染层与既有调用点零改动。主进程公共参数新增 `process_role: 'ui'`、`schema_version`，保留 `app_version`/`app_build_hash`/`os_info`（`platform` 由共享客户端统一附加）。

备选：让 daemon/worker/MCP 经 UI 主进程中转。放弃原因：UI 可关闭/不在（定时任务、MCP 独立拉起 daemon 时），且会把 UI 生命周期变成后台遥测的单点；共享客户端直连 GA 更可靠、实现也更小。

### D2 凭证注入与安全边界

新增 `scripts/steps/generate-analytics-credentials.mjs`：读取 `VITE_APP_GTAG_MEASUREMENT_ID` / `VITE_APP_GTAG_API_SECRET`，写入 `packages/utils/analytics/credentials.generated.json`（占位符/未设置时写入空值或保持缺失），该文件加入 `.gitignore`。解析优先级：运行时环境变量 `GEEKGEEKRUN_GTAG_MEASUREMENT_ID` / `GEEKGEEKRUN_GTAG_API_SECRET` > 生成的 JSON > 视为未配置（客户端 no-op）。UI 现有 `electron.vite.config.ts` 替换逻辑改为在 prebuild/dev 前置步骤调用生成脚本（或保留替换但复用同一环境变量，保证凭证只有一份来源）；`release-ui.yml` 等 CI 在构建前调用该脚本。

安全要求：凭证只进请求 query，不打印、不进参数、不进异常日志；生成文件不入库；`GEEKGEEKRUN_GTAG_DEBUG=1` 时使用 debug endpoint 并打印 GA 返回（仅本地调试）；测试通过注入 transport 断言请求，不访问网络。

### D3 共享会话、进程角色与生命周期

- **会话文件**：`<runtime>/run/analytics-session.json`，内容 `{ session_id, last_active_at }`；读取时若 `now - last_active_at > 30min` 则生成新 ID；写回采用「写临时文件 + rename」原子替换。多进程并发首次创建允许竞态：写入后回读，若文件已有合法 ID 则以文件为准；只有确认自己创建/替换了新会话的进程上报 `app_session_started`（携带当前 `is_first_launch`/`first_seen_version`）。`session_id` 使用 `crypto.randomUUID()`（避免时间戳冲突）。
- **首次启动**：`<runtime>/storage/analytics-first-launch-flag`，内容为首次上报版本号；不存在则 `is_first_launch=true` 并写入；此后读取出 `first_seen_version`。
- **进程角色**：`process_role` 由入口确定——UI `default`/standalone 均为 `ui` 并带 `ui_mode`（`default` 或 `--mode` 值）；daemon 为 `daemon`；worker 由 `--mode` 与 spawn 上下文确定为 `worker` 并带 `worker_mode`；MCP 为 `mcp`。`process_started` 在各自入口最早可上报时（主进程 `app.whenReady` 前、daemon `bootstrapDaemonService` 开始、worker 入口、MCP `main()` 连接前）发出；`process_exited` 在优雅退出路径发出（UI `will-quit`、daemon `close()`/空转退出、worker 正常退出、MCP `onclose`）。
- **窗口生命周期**：在窗口工厂（`packages/ui/src/main/window/*` 与 standalone factory）创建并显示时上报 `window_opened`，关闭时按创建时间计算 `duration_ms` 上报 `window_closed`；`window_type` 由窗口种类固定映射，不读取 `document.title`。
- **UI 进程**：`app.on('before-quit')` 触发 `flush({ timeoutMs: 1000 })` 与 `process_exited`；主窗口 `window-all-closed` 现有 `app.quit()` 行为不变；OOBE `exit-app` 的 300ms 等待改为共享客户端 flush。

### D4 运行、LLM、MCP 与调度事件

**run_id**：`TaskManagerService._spawnAndRegister` 为每次 spawn（包括自动重启）生成 `crypto.randomUUID()` 作为 `run_id`，存入 `WorkerInfo`，并通过 spawn env `GEEKGEEKRUN_RUN_ID` 传给 worker；重启视为新 `run_id`，`restart_count` 保留连续性。`run_started`/`run_ended` 在 daemon 进程由 `TaskManagerService` 上报；`trigger` 来源由启动入口决定（`TasksController.startKnownTask` 区分 UI/MCP 由调用路径或 `owner`/请求来源标记；`ScheduleService` 传 `schedule`；自动重启传 `restart`；其余 `other`）。`run_ended.status` 映射集中为纯函数 `classifyRunEnd({ code, reason, restarting, isStopped })`：

- `USER_STOPPED` → `stopped`
- `restarting === true` → `restarting`（同时发 `worker_restart_scheduled`，`delay_ms=2000`）
- 正常退出（`NORMAL` 或 code 0 且无异常 reason）→ `completed`
- 其余可重启/不可重启崩溃、信号终止、spawn 失败 → `crashed`（信号/异常退出）或 `failed`（spawn 失败/启动错误）

**run_summary**：在 worker/领域层收集计数（`geek-auto-start-chat-with-boss/index.mjs` 的自动开聊/模拟运行主循环、已读不回提醒主流程），在运行结束路径（正常结束、用户停止、不可恢复错误）组装并上报一次；`run_id` 从 env 读取，若为空则生成并使用 `worker_mode` 关联。计数口径：扫描职位、匹配/不匹配/未知、开聊尝试/开始成功/失败、标记不合适、LLM 请求数、LLM 缓存命中数。任务重启导致的中断不强行补报 summary（避免把同一 run 拆成多条），以 `run_ended` 表达中断。

**LLM**：`packages/utils/gpt-request.mjs` 的 `completes(config, messages, options)` 增加可选 `options.purpose`（枚举，默认 `'other'`）与 `options.onUsage` 无侵入透传（或读取返回 usage）；在函数内记录开始时间、在成功/异常出口调用 `track('llm_request_finished', ...)`，包含 token usage（响应 `usage` 可得时）、`stream`、`ok`、`duration_ms`、`error_code`（由 `classifyLlmError` 归类 HTTP 状态/错误码）。各主要调用方在 `options` 传入 `purpose`：`llm-job-filter.mjs`（`filter_list`/`filter_detail`）、`filter-explainer.mjs`（`filter_explain`）、`filter-prompt-builder.mjs`（`prompt_build`/`prompt_polish`）、`filter-rule-generator.mjs`（`rules_generate`）、RNRR 生成（`rnrr_chat`）、简历解析（`resume_parse`）。缓存命中路径（`llm-job-filter-cache.mjs` 命中等）额外上报 `llm_request_finished` 且 `cache_hit: true`、`ok: true`、`duration_ms` 为查缓存耗时、不带 token。`completes()` 自身的成功返回值与异常语义保持不变。

**MCP**：在 `mcp-server/src/tools/index.ts` 用一个 `instrumentTool(name, handler)` 包装所有 `mcp.tool(...)` 注册 handler：执行计时、捕获异常分类后重新抛出（不改变原有返回/错误契约），成功或失败后上报 `mcp_tool_called`；`write_enabled` 取注册时的 `writeEnabled`。

**定时任务**：`ScheduleService` 在 create/update/delete/toggle 成功后上报 `schedule_changed`；调度触发启动任务后上报 `schedule_triggered`（成功/失败 + `error_code`）。

### D5 全局错误上报

- 共享客户端提供 `reportError({ process_role, error_source, error_code, fatal, ... })` 并内置 `installNodeErrorHandlers(client, { role })`：监听 `uncaughtException`/`unhandledRejection`，只在首次/非递归状态上报（用模块内 `reporting` 标志防重入），随后保留原有日志/退出行为（不吞掉控制台错误、不改变退出码）。
- UI 主进程在 `main/index.ts` 安装（避免与既有 `process.on('uncaughtException')` 日志重复时只保留一份日志 + 上报）；渲染层在 `App.vue` 或 `renderer/src/main.ts` 注册 `window.addEventListener('error')` 与 `unhandledrejection`，经 `gtagRenderer('client_error', ...)` 上报（`error_source: 'renderer'`、`fatal: false`）；`instanceof Error` 的 message 只用于归类，不上报。
- worker 崩溃由 daemon 在 exit 处理器中补充 `client_error`（`error_source: 'worker'`、`fatal: true`），仅当无上报退出原因或退出原因为异常时；与 `run_ended` 使用同一 `run_id`。
- 归类纯函数放共享包（`error-classify.mjs`），包含 `network` / `llm_request` / `llm_config` / `browser_launch` / `ffi` / `timeout` / `unknown` 等；测试覆盖未知输入回落 `unknown`。

### D6 队列、批量与 flush

- 事件创建时生成 `timestamp_micros = now() * 1000`（或 `BigInt` 微秒）与 `schema_version`；先入内存队列，同时 append 到本进程队列文件 `<runtime>/analytics/queue/<role>-<pid>-<startTs>.jsonl`（每行一条 JSON，写入失败仅记日志）。
- 发送循环：每 2 秒或队列达到 25 条时触发；用 `transport.send(events)` 发送（每批 `client_id`、`user_properties`、`events[]`，每条 event 带 `timestamp_micros`、`name`、`params`）；成功后从内存队列与队列文件移除对应行（重写文件或按批次读写偏移并定期压缩）；失败按 2s→4s→8s…封顶 60s 退避重试；HTTP 400/401 等 4xx 丢弃该批并记录不含事件内容/凭证的日志。
- 队列容量默认 2000 条（环境变量可调）：超限丢弃最旧事件并在内存中计数（下一次成功发送附带 `analytics_events_dropped` 数值参数或记本地日志），防止磁盘无限增长。
- 孤儿队列：进程启动时可扫描 `queue/` 目录中修改时间超过 1 分钟且对应 PID 已不存在的文件，先原子 rename 为 `.sending` 再投递，成功后删除；避免多进程重复发送（rename 失败则跳过）。
- flush：`flush({ timeoutMs = 1000 })` 立即触发一次发送并等待成功/超时；退出钩子（UI `before-quit`/`will-quit`、daemon `close`/空转退出、worker 退出、MCP `onclose`）调用后继续原退出流程；超时未发送部分保留队列文件待下次补发。
- 测试注入 `transport` 与 `now`，不触网；用假时钟验证批量、退避、容量、flush 超时、孤儿队列补发与时间戳顺序。

备选：只做内存批处理、不落盘。放弃原因：退出/崩溃/断网即丢事件，无法满足轨迹还原；落盘队列是必要成本。另一备选：所有进程写同一队列文件。放弃原因：跨进程并发写/抢锁复杂且易损坏；按进程分文件 + 孤儿接管更简单可靠。

### D7 配置快照与用户属性

- UI 配置加载成功（`OPEN_SETTING_WINDOW` 的配置读取完成/`ui_ready` 后）与 `save-config` 成功后计算白名单快照；用模块级上次快照对象比较全字段，相同则不上报。字段只从已有配置对象派生，不引入自由文本。旧配置正则字段是否存在用 `Boolean(str?.trim())` 转布尔。
- `first_seen_version` 来自首次启动标记；共享客户端每批请求的 `user_properties` 统一附加 `{ app_version, os_platform, ui_mode? }`，并在每条事件的公共参数里附加 `first_seen_version`（保证 spec 中“事件参数包含 first_seen_version”与“用户属性”两处约束同时满足）。

### D8 事件注册表与旧事件治理

- 新建 `packages/utils/analytics/events.mjs`：`EVENTS` 对象按分组登记事件名、允许参数白名单、必填参数与 `schema_version`；导出 `NEW_EVENTS`（本变更跨进程事件 + 复用既有 74 个桌面事件中的公共字段命名约定）、`validateEvent(name, params, { strict })`。客户端发送前：未登记事件名在开发/测试 `strict` 下抛错，生产丢弃并写日志；未登记参数剔除。
- 既有桌面事件注册：把 `packages/ui/src/common/analyticsEvents.ts` 保留为 UI 常量导出，但值/注册表来源迁到共享 `events.mjs`（或 UI 常量补齐 legacy 事件清单）；新增单测扫描 `packages/ui/src` 中 `gtag(`/`gtagRenderer(` 字面量调用与共享客户端调用，确保每个事件名都在注册表里（允许通过常量引用，静态解析常量表）。
- 旧事件敏感参数清理（保持事件名）：
  - `save_config_clicked` / `save_config_and_launch_clicked`：删 `expect_job_name_reg_exp_str` / `type` / `desc`；加 `has_expect_job_name_regex` / `has_expect_job_type_regex` / `has_expect_job_desc_regex` / `expect_companies_count`（字符串按现有 split 口径计数）；
  - `valid_reg_exp_for_*` / `invalid_reg_exp_for_*`：删 `{ v }`，加 `length_bucket`；
  - 参数命名新旧并存：新事件 `snake_case`；旧事件已注册的参数名不改名（避免破坏既有报表），仅按上述清单删敏感项。
- `schema_version` 作为公共参数附加到所有事件（由共享客户端注入），用于后续参数演进。

### D9 测试与验证策略

- 共享包单测（node project）：事件注册表校验、会话文件并发/TTL/损坏、首次启动标记、队列/批量/退避/容量/flush/孤儿队列（注入假 transport 与假时钟）、错误归类与防递归、凭证解析优先级与 no-op。
- 进程集成：daemon `TaskManagerService` 测试 mock 共享客户端断言 `run_started`/`run_ended`/`restart`/`client_error` 与 `GEEKGEEKRUN_RUN_ID` 注入；`gpt-request.test.mjs` 断言成功/失败/流式/usage 与 purpose；`mcp-server` 工具契约测试断言 `mcp_tool_called` 不改变返回；UI 配置保存测试断言 `app_state_snapshot` 去重与白名单。
- E2E：不触网（transport no-op 或假端点），重点回归窗口/进程生命周期与退出 flush 不阻塞；沿用精确 `-g` 定向运行。
- 静态自查：新事件/新代码不含敏感内容（沿用仓库敏感信息自查），`pnpm test:unit`、`pnpm test:coverage`、`pnpm --filter geekgeekrun-ui build`、`verify:typecheck-ratchet` 通过。

## Risks / Trade-offs

- [GA4 Measurement Protocol 配额/事件量增加：新增 process/window/run/LLM 事件会显著提高事件量] → 生命周期事件低频；不允许高频进度事件进入统计通道（`run_summary` 只在结束发一次）；批量发送；必要时对 `process_started`/`process_exited` 做采样或关闭（配置项）。
- [跨进程共享会话文件存在竞态] → 临时文件 + rename，写入后回读确认；竞态最坏结果是生成两个会话 ID，不丢事件、不阻塞业务。
- [落盘队列带来磁盘占用/敏感数据落盘风险] → 队列只含已脱敏事件（注册表剔除未登记参数）；容量 2000 条上限 + 孤儿清理；队列目录位于用户运行时目录，事件不含用户内容。
- [主进程退出时 flush 等待拖慢退出] → 1 秒硬超时，失败保留队列下次补发；不改变退出码；OOBE 现有 300ms 保持更短或复用共享 flush 配置。
- [既有事件参数变更影响已有 GA4 报表] → 仅删除敏感参数并补充安全替代参数，事件名不变；发布说明标注分析口径变化；若需要历史连续性，可在看板层用布尔替代字段重建。
- [在多个包引入 analytics 客户端增加打包复杂度/凭证泄漏风险] → 生成凭证文件放 gitignore；CI secrets 沿用现有变量；传输层代码不打印 query；提供 `GEEKGEEKRUN_GTAG_DISABLE=1` 测试全局关闭。
- [worker/daemon 无 UI 时凭证缺失导致 no-op] → 通过构建期注入生成文件解决；开发环境用 env；README/CI 补充说明。
- [旧事件改造面较大，可能引入回归] → 按事件分组小步提交；先补注册表与客户端，再逐组迁移；旧事件名与触发点不变；单测与敏感信息自查兜底。

## Migration Plan

1. **阶段一（基础）**：新增共享客户端/传输/会话/队列/注册表与测试；UI 主进程切换到共享客户端（保持 `gtag` 行为兼容），凭证生成脚本接入开发与 CI。
2. **阶段二（生命周期与可靠性）**：接入 UI 进程/窗口/退出 flush、daemon/worker/mcp 的进程生命周期、全局错误上报；验证多进程共享会话。
3. **阶段三（结果事件）**：接入 daemon 运行生命周期（run_id 传递）、worker/领域 `run_summary`、LLM `completes()` 与缓存、MCP 工具、定时任务事件。
4. **阶段四（状态与治理）**：接入 `app_state_snapshot`、用户属性；旧事件敏感参数清理与注册表全覆盖；回归全部受影响测试。
5. **回滚**：每个阶段独立可回滚；共享客户端可用 `GEEKGEEKRUN_GTAG_DISABLE=1` 整体关闭上报而不影响业务；注册表校验在生产环境默认“剔除未登记参数”而非阻塞，使客户端回退安全。

## Implementation Notes

- **共享客户端落地**：`packages/utils/analytics/` 已实现 `client.mjs` / `transport.mjs` / `session.mjs` / `credentials.mjs` / `events.mjs` / `legacy-events.mjs` / `error-classify.mjs` / `default-client.mjs` 与 `.d.mts`；会话文件在 `<runtime>/run/analytics-session.json`，队列为每进程独立文件 `<runtime>/analytics/queue/<role>-<pid>-<ts>.jsonl` 并在启动时接管孤儿队列；`GEEKGEEKRUN_GTAG_DISABLE=1` 全局关闭，`GEEKGEEKRUN_ANALYTICS_STRICT=1` 开启严格校验。
- **凭证注入**：`scripts/steps/generate-analytics-credentials.mjs` 生成 gitignore 的 `credentials.generated.json` 并由 `packages/ui/scripts/run-build-workspace-deps.mjs` 在 dev/build 前置执行；同时 `electron.vite.config.ts` 把 `VITE_APP_GTAG_*` 注入 UI 主进程 `utils/gtag/index.ts` 的占位常量，`initUiAnalytics()` 将其写入 `GEEKGEEKRUN_GTAG_*` 环境变量，使由 UI 派生的 daemon/worker 自动继承；daemon/MCP 也可用运行时环境变量或生成文件。
- **UI 埋点适配**：`utils/gtag/index.ts` 的 `gtag()` 保持原签名并继续携带 `app_build_hash`/`t`/`os_info` 等既有字段，内部委托共享客户端；`process_role` 由入口 `--mode` 与 `isKnownWorkerMode` 判定（worker 模式带 `worker_mode` 与 `parent_role: daemon`，其余 Electron 模式为 `ui` + `ui_mode`），并在 `before-quit` 做 1 秒有界 flush；OOBE 退出复用共享 `flushUiAnalytics(300)`；窗口工厂统一通过 `window-lifecycle.ts` 上报 `window_opened/closed`。
- **运行汇总**：`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 通过既有 hooks 计数并在退出路径/process exit 上报 `run_summary`；`READ_NO_REPLY_AUTO_REMINDER_MAIN` 包装发送函数计数并同样在 exit 上报；LLM 请求/缓存命中计数由 `default-client.mjs` 进程级计数器提供。`run_summary` 的 `run_id` 取自 daemon 注入的 `GEEKGEEKRUN_RUN_ID`，缺失时生成随机 UUID。
- **LLM/MCP/调度**：`gpt-request.mjs` 在 `completes` / `completesStream` 成功与异常出口上报并将 `purpose` 传入；`llm-job-filter.mjs` 传 `filter_list` / `filter_detail`，缓存命中路径上报 `cache_hit: true`；MCP 通过 typed Proxy 包装所有工具注册；`ScheduleService` 在 upsert/remove 与 `runOne` 上报调度事件。
- **错误与注册表**：`client_error` 额外允许 worker 崩溃时携带 `run_id` 以关联 `run_ended`（已回写 spec）；`legacy-events.mjs` 收录既有 UI 事件名，敏感参数清理覆盖 `save_config_*`、`valid/invalid_reg_exp_for_*`。
- **验证结果**：验收环境全量单测 275 文件 / 2837 用例通过（13 skipped），覆盖率行覆盖率 84.89% ≥ 80%；`pnpm verify`（modules / worker-clean）通过；`pnpm --filter geekgeekrun-ui build` / `build:unpack` 通过；定向 E2E（配置保存、启动重试、OOBE 关闭确认）通过；typecheck 改动文件无新增错误（棘轮仍报既有 94 vs 基线 93，与本次无关）。
