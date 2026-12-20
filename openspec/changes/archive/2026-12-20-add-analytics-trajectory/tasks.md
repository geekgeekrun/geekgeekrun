## 1. 共享遥测基础（`packages/utils/analytics/`）

- [x] 1.1 新建 `packages/utils/analytics/`（`client.mjs`、`transport.mjs`、`session.mjs`、`credentials.mjs`、`events.mjs`、`legacy-events.mjs`、`error-classify.mjs`、`default-client.mjs` 及 `.d.mts`），并新增 `scripts/steps/generate-analytics-credentials.mjs`、`.gitignore` 条目与 UI 前置生成；`analytics.test.mjs` 验证环境变量/生成文件优先级、缺失/占位符 no-op、`GEEKGEEKRUN_GTAG_DISABLE=1` 关闭与不创建运行时文件
- [x] 1.2 实现共享会话文件与首次启动标记并注入 `app_session_started`/`process_started`/`process_exited`；`analytics.test.mjs` 覆盖新建/复用/过期/损坏/首次启动 true→false 与 `first_seen_version`
- [x] 1.3 实现事件注册表（schema 版本 2、参数白名单、必填字段）与客户端校验、公共参数、顶层 `timestamp_micros`；`analytics.test.mjs` 与 `registry-coverage.test.mjs` 覆盖校验/脱敏/UI 事件全登记
- [x] 1.4 实现批量发送与每进程持久化队列：2s/25 条批处理、退避重试、4xx 丢弃、容量上限 2000、启动孤儿队列接管；单测覆盖离线队列补发、原时间戳保持、4xx、容量
- [x] 1.5 实现 `flush({ timeoutMs })` / `shutdown()` / `process_exit` 记录与全局关闭；单测覆盖 flush 超时保留队列、错误不抛出
- [x] 1.6 实现 `classifyError` 与 `installNodeErrorHandlers` 防递归上报；单测覆盖分类、未知回落 `unknown`、上报失败不递归

## 2. UI 进程接入与旧事件治理

- [x] 2.1 UI `utils/gtag/index.ts` 改为委托共享客户端并保留 `gtag` 公共签名/旧公共字段；`electron.vite.config.ts` 注入构建期凭证占位常量、`run-build-workspace-deps.mjs` 执行凭证生成脚本；现有 UI 测试通过
- [x] 2.2 接入 UI `process_started`/`process_exited`、12 个窗口工厂的 `window_opened`/`window_closed`（`window-lifecycle.ts` + 单测）、渲染层 `App.vue` error/unhandledrejection 捕获 `client_error`；主进程/daemon/MCP 安装 Node 错误处理器
- [x] 2.3 接入 UI `before-quit` 1 秒有界 flush、OOBE `oobe:exit-app` `flushUiAnalytics(300)`、进程 `exit` 同步入队 `process_exited`（独立助手走同一主进程 `before-quit`）；共享客户端单测覆盖 flush 超时与队列保留
- [x] 2.4 接入 `app_state_snapshot`（`app-state-snapshot.ts`，`ui_ready` 后与配置保存后上报、白名单去重）；`app-state-snapshot.test.ts` 断言白名单字段、脱敏、去重与变化重报
- [x] 2.5 清理 `save_config_clicked`/`save_config_and_launch_clicked` 正则原文（改布尔/`expect_companies_count`）与 `valid/invalid_reg_exp_for_*` 的 `v`（改 `length_bucket`）；全部 UI 既有事件纳入 `legacy-events.mjs`；`registry-coverage.test.mjs` 扫描源码断言全部登记且敏感参数已清理

## 3. daemon / worker / LLM / MCP / 调度

- [x] 3.1 `bootstrapDaemonService` 初始化 daemon 客户端（`process_started`），`close()`（含信号/空转原因）上报 `process_exited` 并 flush；`daemon/src/analytics.test.ts` 断言初始化角色、错误处理器、默认客户端注册与单例
- [x] 3.2 `TaskManagerService` 为每次 spawn 生成 `run_id` 并通过 `GEEKGEEKRUN_RUN_ID` 注入 worker，上报 `run_started`/`run_ended`/`worker_restart_scheduled` 与异常退出 `client_error`；`classifyRunEnd` 状态映射有单测，既有 task 集成测试通过；controller 与 schedule 传入 trigger 来源
- [x] 3.3 自动开聊 worker 通过 hooks 计数并在退出路径/process exit 上报 `run_summary`；已读不回提醒包装发送函数计数并在 exit 上报；LLM 请求/缓存计数来自 `default-client.mjs` 计数器；复用 run_id 环境变量（缺失回退随机 UUID）
- [x] 3.4 `gpt-request.mjs` 的 `completes` / `completesStream` 接入 `llm_request_finished`（成功/失败/流式、耗时、usage、归类 error_code，保持返回/异常语义），调用方传入 `purpose`（filter_list/filter_detail/filter_explain/prompt_polish/rules_generate/resume_parse/rnrr_chat）；缓存命中上报 `cache_hit: true`；`gpt-request.test.mjs` 与 `gpt-request.analytics.test.mjs` 通过
- [x] 3.5 MCP 用 typed Proxy 包装全部工具上报 `mcp_tool_called`（工具名、成功/失败、耗时、write_enabled），不改变返回/错误契约；MCP 入口接入 `process_started` 与文流关闭前 `process_exited` flush；`tools/analytics.test.ts` 与既有工具契约/集成测试通过
- [x] 3.6 `ScheduleService` 在 upsert/remove 上报 `schedule_changed`（create/toggle/update/delete）、`runOne` 上报 `schedule_triggered`（成功/失败错误码）并传 `trigger: schedule`；`schedule.analytics.test.ts` 与既有调度测试通过

## 4. 验证与收尾

- [x] 4.1 共享包与各进程相关单测全部通过（含新增会话/队列/注册表/错误归类/run 生命周期/LLM/MCP/调度/配置快照/旧事件脱敏），且新增代码纳入覆盖率门槛不跌破 80%
- [x] 4.2 在独立验收环境运行 `pnpm --filter geekgeekrun-ui build`、`pnpm verify:typecheck-ratchet` 与 `pnpm test:unit`；对受影响的 UI 交互（配置保存、OOBE 退出、独立助手启动/退出）用精确 `-g` 跑相关 E2E，确认无回归且不触达真实 GA
- [x] 4.3 `openspec validate add-analytics-trajectory --strict` 通过；敏感信息自查通过；`CLAUDE.md` 已记录共享客户端、凭证脚本与 `GEEKGEEKRUN_GTAG_*` / `GEEKGEEKRUN_GTAG_DISABLE` / `GEEKGEEKRUN_ANALYTICS_STRICT` 用法；实现说明回写 `design.md`
