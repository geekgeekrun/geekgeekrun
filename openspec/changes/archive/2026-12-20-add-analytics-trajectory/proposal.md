## Why

`add-feature-analytics` 补齐了桌面端（Electron 主进程 + 渲染层）新功能的 UI 点击与漏斗事件，但用于“还原完整用户轨迹、统计真实用户行为”仍有结构性缺口：

- `daemon`、`worker`、`mcp-server` 进程内没有任何埋点：一次运行扫了多少职位、匹配/不匹配多少、开聊成功多少、耗时多久、为什么退出、LLM 调用延迟与 token、MCP 工具是否被调用，全部不可见；
- 没有应用/进程/会话生命周期事件，`session_id` 仅存在各进程内存中且每次启动重置；没有首次启动标记、没有退出/崩溃记录；
- 投递是单条 fire-and-forget `fetch`，无队列/重试/退出 flush；客户端时间只作为普通参数 `t`，GA4 实际按请求到达时间记录，轨迹顺序会失真、退出与弱网会丢事件；
- 没有全局错误上报（`application_error` 辅助函数定义后从未调用），无法统计错误率与异常退出；
- 旧事件中仍有正则文本等敏感/不稳定参数，且缺少统一事件注册表与版本。

这些缺口导致目前只能回答“某个按钮被点了多少次”，还不能可靠回答 DAU/留存、任务成功率、模型成本、Agent/定时任务使用情况，也不能逐条还原“点开始 → 运行中 → 失败/成功”的用户轨迹。本次变更提出完整的跨进程遥测方案，作为下一阶段实现依据。

## What Changes

- **跨进程遥测客户端**：抽出共享的 Node 端 GA4 Measurement Protocol 客户端（`packages/utils/analytics`），供 `ui` 主进程、`daemon`、`worker`、`mcp-server` 共用；渲染层继续经 IPC 转发。凭证由构建期生成/注入并支持 `GEEKGEEKRUN_GTAG_*` 环境变量覆盖，缺失时自动 no-op；不把密钥写入仓库或事件参数。
- **会话与进程生命周期**：
  - 运行时目录维护跨进程共享的会话（30 分钟 TTL），所有进程事件使用同一 `session_id`；
  - 每条事件带 `process_role`（`ui` / `daemon` / `worker` / `mcp`）、`ui_mode`（独立助手模式）、`app_version`、`platform`；客户端时间写入 GA4 顶层 `timestamp_micros`；
  - 新增 `app_session_started`、`process_started`、`process_exited`、`window_opened`、`window_closed`，以及首次启动标记 `is_first_launch` / `first_seen_version`；
  - 优雅退出/空转退出/worker 结束/MCP stdio 关闭前做有限时间 flush。
- **运行与业务结果事件**：
  - daemon 侧：`run_started` / `run_ended` / `worker_restart_scheduled`（`run_id`、`worker_id`、`worker_mode`、触发来源、退出原因码、耗时、重启次数）；
  - worker/领域侧：`run_summary`（扫描/匹配/不匹配/未知/开聊尝试/开聊成功/开聊失败/标记不合适/LLM 请求数/缓存命中数等计数，不含职位或聊天内容）；
  - LLM：在统一 `completes()` 出口上报 `llm_request_finished`（用途、成功/失败、耗时、token 用量、缓存命中、归类错误码）；
  - MCP/调度：`mcp_tool_called`、`schedule_triggered` / `schedule_updated`；
  - 使用随机 `run_id` 关联同一次运行，替代/避免上报业务表 ID。
- **错误与可靠性**：
  - 渲染层 `window.onerror` / `unhandledrejection`、各 Node 进程 `uncaughtException` / `unhandledRejection`、worker 异常退出统一上报 `client_error`（`process_role`、`error_source`、归类 `error_code`、是否致命），不上报堆栈/原文；
  - 共享客户端实现内存+落盘队列、批量上报、指数退避重试、进程退出 flush（有界超时）、重复事件去重上限与队列容量上限；
  - 所有进程启动/退出/崩溃路径都有可关联的进程生命周期事件。
- **配置快照与用户属性**：
  - `app_state_snapshot`：在 UI 就绪与配置保存后上报白名单状态（匹配方式、是否配置模型、启用简历数、职位来源启用数、计薪方式数/筛选条件是否启用、是否开启摸鱼/钉钉等），只含布尔/计数/枚举，不含 Prompt、正则、公司名、城市列表文本等用户内容；
  - 事件携带 `user_properties`（`app_version`、`os_platform`、`ui_mode`）与 `first_seen_version`。
- **事件契约与旧事件治理**：
  - 新增共享事件注册表，覆盖本次所有新事件并校验事件名、参数白名单和 schema 版本；
  - 清理既有事件的敏感/不稳定参数：移除 `save_config_clicked` / `save_config_and_launch_clicked` 中的正则文本，并补充安全替代参数（如是否填写某正则的布尔值/字段数）。
- **验收与可观测性**：提供本地/测试用假 GA endpoint 或 transport 注入，可在单测与 E2E 中验证事件序列、会话归属、顺序时间戳与退出 flush；不触达真实 GA。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `analytics`: 在既有 UI 埋点约定之上追加跨进程遥测、共享会话与进程生命周期、运行/LLM/MCP/调度结果事件、全局错误与可靠投递、配置快照/用户属性、事件注册表与旧事件敏感参数治理等 requirement。

## Impact

- 新增共享包代码：`packages/utils/analytics/`（客户端、队列、事件注册表、会话文件、凭证解析与类型声明）
- `packages/ui`：
  - `src/main/utils/gtag/**` 改为复用共享客户端；新增 main/renderer 全局错误捕获、窗口生命周期与 flush；
  - `src/renderer/src/utils/gtag.ts` 与既有事件调用点的参数清理（`save_config_*` 等）
- `packages/daemon`：启动/退出与会话生命周期、`TaskManagerService` 运行与 worker 事件、调度触发事件、配置快照所需状态读取（仅白名单）
- `packages/geek-auto-start-chat-with-boss` 与 `packages/utils`：自动开聊/已读不回运行汇总计数、`gpt-request.mjs` 的 LLM 结果埋点、读取 `run_id`
- `packages/mcp-server`：工具调用包装与退出生命周期
- 构建与发布：CI/打包脚本生成共享 analytics 凭证模块（沿用现有 `VITE_APP_GTAG_MEASUREMENT_ID` / `VITE_APP_GTAG_API_SECRET` secrets，不入库）
- 测试：新增共享客户端/队列/会话/事件注册表单测、daemon 任务生命周期测试更新、事件参数脱敏与敏感信息扫描
- 兼容性：旧事件名称保持不变；移除/替换敏感参数属于分析口径变更，需在发布说明中标注；GA4 端无需新增服务端组件
- 不在本次范围：GA4 后台看板/报表定义、用户可视化轨迹 UI、跨设备用户识别、新的用户协议/同意流程
