## Context

见 `proposal.md` 的 Why。当前埋点实现与约束：

- 唯一上报通道是 `packages/ui/src/main/utils/gtag/index.ts` 的 `gtag(name, params)`：合并 `app_version` / `app_build_hash` / `os_info` / `t`，事件名 `-` → `_`，动态加载 `Analytics.ts` 向 GA4 Measurement Protocol POST；`Analytics.fireEvent` 用 `try/catch` 吞掉网络异常（fire-and-forget）。
- 渲染层 `packages/ui/src/renderer/src/utils/gtag.ts` 的 `gtagRenderer` 经 `ipcRenderer.send('gtag', ...)` 转发，主进程 `initPublicIpc` 的 `ipcMain.on('gtag')` 接住并附加 `electron_log_source: 'renderer'`；渲染层附加 `screen_w` / `screen_h` / `screen_dpr`。多数页面模块各自包一层 `gtagRenderer` 附加 `scene`（如 `gascwb-config`、`resume-editor`、`rnrr-config`），但 `features/**` 组件没有包装，需按场景补。
- 既有事件约 250 个，集中在：主流程/自动开聊（`new_chat_startup`、`job_marked_as_not_suit`、`launch_boss_site_ready`、`GtagPlugin` 钩子等）、已读不回提醒（`rnrr_*`）、浏览器助手/下载、大模型配置、配置页筛选条件、历史记录页（`job_library_*`、`mansr_*`、`start_chat_record_*`）、简历编辑（`resume_*`）、Cookie 助手、首次运行协议与更新检查。
- 后续多平台扩展：`new_chat_startup` 与 `job_marked_as_not_suit` 追加非敏感枚举字段 `recruitPlatform`（`boss` / `liepin` / `linkedin`），用于区分职位来源平台；不改变事件名、触发语义与其它既有参数，详见主 spec「求职平台标识参数」。
- `c4ebdb08` 之后新增、目前几乎无埋点的界面：`page/Oobe/**`（除旧有 `oobe_restart_clicked` 与 CookieAssistant 的 `oobe_auto_launch_login`）、`features/SkillInstaller/**`（除 `open_skill_installer_clicked`）、`features/filter-authoring/**`、`page/PromptWizard/**`、`page/MainLayout/GeekAutoStartChatWithBoss` 的模拟运行/mock 预览/简历匹配与薪资类型新控件、`page/BootstrapSplash`（仅 `bootstrap_mounted`）；`ResumeEditor` 已有多简历事件，缺导入失败与简历拦截。
- 约束：不新增依赖；不引入 daemon/MCP/worker 上报通道；不得改变现有业务流程、保存语义或用户可见行为；现有事件中部分参数携带正则文本（如 `save_config_clicked`），属既有行为，本变更不追溯修改。

## Goals / Non-Goals

**Goals:**

- 以最小改动（在各触发点直接调用 `gtag` / 局部包装的 `gtagRenderer`）覆盖 `specs/analytics/spec.md` 中的 74 个新事件。
- 所有新事件参数可枚举、可聚合，足以回答：OOBE 漏斗与跳过率、Skill 管理使用与失败率、Prompt/解读/规则生成的使用与成功率、模拟运行启动与拦截原因、启动失败原因分布、新配置控件使用率。
- 保持既有 250 个事件不变；埋点调用无副作用、无阻塞。

**Non-Goals:**

- 不接入或改造 daemon / MCP server / worker 进程（如 MCP 工具调用、Agent 简历导入、定时任务、LLM usage 记录）；它们当前不在 Electron 主进程内，缺少 `gtag` 运行环境，另行评估。
- 不补录旧功能的历史事件，不统一改造既有事件的参数结构（例如既有事件里的正则文本）。
- 不上报任何用户内容用于分析/训练；不做用户级行为画像。
- 不在本变更中新增 GA4 后台配置、看板或服务端接收端。

## Decisions

### D1 复用现有 `gtag` 通道，新增事件直接在触发点调用

在现有 `gtag` / `gtagRenderer` 之上补齐，不新建独立 telemetry SDK。渲染层每个新事件在对应页面/组件内调用局部包装的 `gtagRenderer`（附加 `scene`），主进程事件（OOBE 窗口生命周期）直接 `import gtag from '.../utils/gtag'`。

- 备选：把埋点集中到一个全局 `track(event, params)` 映射层。放弃原因：现有代码已直接调用 `gtag`/`gtagRenderer`，集中层会与既有风格割裂且增加重构面；用“局部包装 + 常量表/类型”即可保证拼写。
- 实现约定：为各功能组建一个小模块或常量对象导出事件名（可选但推荐，便于单测 grep 与避免拼写漂移）；不强制所有调用点必须经常量。

### D2 命名、参数与隐私约束

事件名沿用现有 `snake_case`（`gtag` 会把 `-` 转 `_`）；参数用小写 snake_case key（新事件），值只用标量与有限枚举/计数。错误统一为 `error_code` 枚举，由纯函数把原始异常归类（如 OOBE 保存失败 → `write_failed`、简历导入异常消息含 `TOO_MANY_RESUMES` → `too_many_resumes`），**不传原始 `Error.message`/`detail`**。新增事件不得包含 Prompt、正则、简历、职位内容、路径、密钥。

- 与既有事件风格的差异：既有事件参数有 `camelCase`（如 `jobSource`、`chatStartupFrom`）与直接传 `err`；新事件按 `snake_case` + `error_code` 约束，只在 `specs/analytics/spec.md` 内执行，不改旧事件。
- 需要在实现时用单测覆盖参数白名单，防止回归把错误原文或敏感字段传进去。

### D3 主进程与渲染层的职责边界

- **主进程**负责窗口/生命周期类事件，因为这类状态只有主进程可靠持有：
  - `oobe_wizard_opened`：`openOobeWindow` 增加 `source: 'startup' | 'restart'` 参数；形成新窗口时上报一次（已有窗口复用聚焦不上报），并附带 `isFirstLaunchNoticeApproveFlagExist()` 与 `hasValidBossCookie()`。
  - `oobe_window_closed`：`win.once('closed')` 中上报 `completed`。
  - 渲染层新增 IPC `oobe:set-current-screen`，每次屏幕/子视图变化时把 `{ screen_key, step_key, step_index, sub_view }` 快照同步给主进程（加载中为 `screen_key: 'boot'`、加载失败为 `'boot_error'`，不带 step 字段）；主进程按窗口保存最新快照。
  - 窗口右上角关闭按钮：主进程在 `win.on('close')` 中立即上报 `oobe_close_clicked { source: 'window_close', ...lastScreen }`（无论是否被关闭确认拦截），随后保留原有放行/拦截逻辑；`closed` 时仍上报 `oobe_window_closed`。
  - 协议页「不同意并退出」走 `oobe:exit-app` IPC：主进程在该 handler 中带当前快照上报 `oobe_close_clicked { source: 'cancel_button', ...lastScreen }` 并等待上报（加短超时兜底）后再 `app.exit(0)`，避免进程立刻退出丢事件；渲染层不重复上报。
  - 欢迎页「暂不配置」与加载失败页「关闭窗口」两个界面按钮由渲染层直接上报 `oobe_close_clicked { source: 'cancel_button', ...当前屏幕快照 }`；欢迎页流程把本次 `source` 传入关闭确认函数，后续取消/确认复用同一 `source`。
  - 由 `OPEN_SETTING_WINDOW/ipc/index.ts` 的 `pre-enter-setting-ui` 传 `source: 'startup'`，`OOBE_CHANNELS.openWizard` 传 `source: 'restart'`。
- **渲染层**负责所有用户操作、屏幕切换、结果类事件（OOBE 其余事件、Skill、filter-authoring、模拟运行、启动页、简历与配置页控件）。
- 渲染层组件间复用的 `FilterExplanationDialog` 增加可选 `surface` prop（默认 `'config'`；OOBE `StepReview` 传 `'oobe_review'`），由对话框内部统一上报 `filter_explanation_requested/success/error`，避免在两个调用方重复埋点；`oobe_ai_review_clicked` 因此不需要单独定义。

### D4 OOBE 屏幕漏斗的去重与时机

`oobe_screen_viewed` 在状态初始化成功且 `state` 就绪后，监听 `currentScreenKey` 以及 `llmConfigView`/`searchView` 子视图变化，用“上次上报的 screen+view 键”去重，保证每次可见屏幕变化只上报一次；初次加载成功立即上报一次欢迎页。`duration_ms` 用初始化成功的时间戳记录到 `oobe_wizard_completed`。

关闭/取消流程以 `oobe_close_clicked` 为点击那一刻的主事件：`source` 区分窗口右上角关闭按钮（`window_close`）与界面取消/退出按钮（`cancel_button`：欢迎页「暂不配置」、协议页「不同意并退出」、加载失败页「关闭窗口」），并带当前 `screen_key`、`step_key`、`step_index`、`sub_view`。窗口 X 由主进程在 `close` 事件上报（依赖 `oobe:set-current-screen` 同步的屏幕快照，覆盖任意步骤包括非欢迎页），界面按钮由渲染层上报（协议页退出由主进程在 `oobe:exit-app` 等待上报后退出）。欢迎页确认框点击「取消」上报 `oobe_close_confirm_cancelled`（带 `source`、`screen_key: 'welcome'`、`step_key: 'welcome'`）；确认跳过上报 `oobe_skipped`（带同一 `source` 与 welcome 步骤字段）；最终窗口关闭仍由主进程 `oobe_window_closed { completed }` 记录。

`StepReview` 与 `StepSearch` 的保存逻辑分别上报 `oobe_config_saved` / `oobe_config_save_failed`，参数从 store 读取匹配方式、大模型意愿与当前屏幕；`oobe_config_saved` 在 `saveCompleteConfig` 成功后上报，`oobe_config_save_failed` 在任何 save 抛错时上报（历史写入失败按既有逻辑只记日志，不阻断保存，不报 save_failed）。

### D5 模拟运行拦截原因的结构化

`handleSimulateRun` 目前通过 `ensureFormValidForRun()` 得到 boolean，无法区分是已运行、Prompt 缺失、简历拦截取消、表单校验还是模型额度取消。设计上把它改为返回结构化结果（如 `{ ok: true } | { ok: false; reason: SimulateBlockReason }`），在 `handleSimulateRun` 的每个提前 return 分支上报 `simulate_run_blocked`；`simulate-run-guard.ts` 的 `checkLlmConfigOrGuide` / `confirmLlmQuota` 返回值与现有单测保持兼容（可扩展返回原因枚举），不改弹窗文案与流程。

模拟运行启动成功时用组件内 `ref` 记录启动时的 `match_type`；`handleWorkerExited` 中仅当 `isSimulation && !restarting` 上报 `simulate_run_finished` 并清理记录。`simulate_run_start_failed` 在启动 IPC 抛错的 catch 分支上报。

### D6 启动页计时与慢提示

`BootstrapSplash` 已有 `mountedAt` 与 3 秒慢提示定时器。新增逻辑：
- 每次 `startWait` / `runStartupAction` 开始时记录当前等待起点（供 `startup_failed` / 重试链路使用 `elapsed_ms`；`startup_ready` 用自页面挂载起的总耗时）并重置 `slowReported`。
- `scheduleSlowHint` 的定时器触发进入 `slow` 态时上报一次 `startup_slow_hint_shown`。
- `applyResult(false)` 上报 `startup_failed`（只取 `reason`、`Boolean(canForce)`、耗时，不取 `message`/`detail`）。
- `handleRetry` / `handleForceRestart`（确认后）/ `handleQuit` 分别上报点击事件，携带当前失败原因；重试后若成功则由 `startup_ready` 收尾。

### D7 简历与配置页补充埋点的位置

- `ResumeEditor.startImport` 开始时上报 `resume_import_started`（`file_count`），catch 分支按既有错误分类（`describeImportError` 的 `TOO_MANY_RESUMES`、`UNSUPPORTED_FILE` 等）上报 `resume_import_failed`；成功仍沿用既有 `resume_imported`，不重复。
- 配置页 `validateJobFilterMatchType` 中原 `openResumeGateDialog` 调用处上报 `resume_gate_dialog_shown { reason }`；`openResumeGateDialog` 内部 10 秒计时器自动继续时上报 `resume_gate_action { action: 'auto_continue', reason }`，按钮点击走 `closeResumeGate(action)` 时上报对应 action；`cancel` 分支（点击遮罩等取消路径）同样记录。
- 配置页为新控件加 `@change` 处理：薪资类型 checkbox group 的变更（对比前后值或使用 change 事件参数）上报 `expect_salary_type_toggled`；`el-tabs` 的 `jobFilterMatchType` 变化上报 `job_filter_match_type_changed`；`jobFilterListBatchSize` 的输入提交（blur/change，已有 `handleJobFilterListBatchSizeChange` 附近逻辑）上报 `job_filter_list_batch_size_changed`，只用规范化后的数值。`jobFilterUseResume` 的 `@change` 上报 `job_filter_use_resume_toggled`。

### D8 筛选条件创作组件的埋点归属

- `PromptAuthoringPanel`：`buildPrompt` 成功/失败、`handlePolish`、`applyPreview`、`openManualRuleDialog`、`generateRulesForPrompt`、`applyRules`、`openWizard` 入口与向导结果。
- `PromptWizard` 页面与 `PromptWizardPanel`：向导窗口挂载上报 opened；步骤变化 watch `step` 上报 step_changed；`finish` 上报 finished；`cancel`/窗口关闭上报 cancelled 并带当前 step。因 `PromptWizardPanel` 也用于别处吗？当前只在独立窗口 `page/PromptWizard` 使用；事件放在 panel 内最稳，`purpose` 由页面通过 `promptWizard.getParams()` 相关参数或从页面 context 传入（当前 panel props 没有 purpose，需要在 `page/PromptWizard` 读取 params 后传给 panel 或由 panel 的 finish/cancel emit 由页面补充 purpose）。设计：由 `page/PromptWizard` 负责 `opened/finished/cancelled` 并传入 purpose，panel 负责 `step_changed`（接收可选 `scenePurpose` prop 或由页面 watch 其 expose 的 step）。为降低侵入，推荐在 `PromptWizard` 页面用 `params.showCompanyDescription` 映射 purpose（`rule` 时 showCompanyDescription=false；更稳妥的是把 purpose 作为参数从主进程 `filter-authoring/prompt-wizard-window.ts` 的 params 传入——检查该 IPC 请求是否有 purpose 字段，当前 `openWizard({ showCompanyDescription, initialNotSuitConfig, initialActiveRange })` 没有显式 purpose；可在主进程打开窗口时给 params 增加 `purpose`，或由调用方传 `purpose` 经 preload 参数带回渲染层）。
- `FilterAssetDrawer`：打开时由父页面在 `openAssetDrawer(scope)` 或抽屉 `watch(modelValue)` 上报 `filter_asset_drawer_opened`；`FilterAssetList` 的 `handleUse`/`handleFavorite`/`handleDelete` 分别上报 used/favorited/deleted（需把 scope/kind 传入或用 props）。
- `JobTypePickerDialog`：打开时上报 opened（新增 `watch(modelValue)`，surface 由父页面传入 prop 或从调用处 wrapper 传入，默认 `'config'`，OOBE `FilterJobType` 传 `'oobe'`）；`apply()` 上报 applied（`selected_count`）；`clearSelection()` 上报 cleared。

### D9 测试与类型

- 为错误分类/枚举映射等纯逻辑写 Vitest 单测；对每个埋点调用点复用现有组件/页面测试（多数新功能已有 `.test.ts`，可 `vi.mock('@renderer/utils/gtag')` 或 spy `gtagRenderer` 断言事件名与参数）。
- 主进程 OOBE 生命周期事件可用现有 `oobe` 单测 mock `gtag` 断言；不改 `gtag` 本身的行为（公共参数、命名转换、fetch 失败吞掉异常）。
- 实施阶段按仓库规则：改 UI 交互需跑相关单测；如改动影响可见交互的测试断言，跑对应 E2E 用例（`-g` 精确匹配），不跑全量。

## Risks / Trade-offs

- [事件量增加，部分事件较细（如 `oobe_screen_viewed`、向导步骤变化）] → 事件名和粒度与现有一致（现有 250 个交互事件）；通过 `scene` 与 `screen_key` 可聚合，不增加后端成本之外的副作用。
- [组件测试可能未 mock 新依赖或 window.api 导致测试失败] → 埋点调用放在已有交互逻辑旁、不改变控制流；调用处失败已被 `gtagRenderer` 的 try/catch 与 `gtag` 的异步吞错兜底。
- [OOBE Prompt 生成与 filter-authoring 的事件可能重复或混淆（`oobe_prompt_generated` vs `filter_prompt_generate_finished`）] → OOBE 仅在 `StepReview` 用 `oobe_prompt_generated`；`filter_prompt_*` 仅在配置页 `PromptAuthoringPanel` 与其向导窗口触发，互不重叠。
- [主进程 OOBE `source` 需要改动 `openOobeWindow` 调用方与测试签名] → 给 `source` 默认值 `'restart'` 或显式传入，避免破坏现有调用与单测；单测同步补充。
- [既有事件里已有敏感/内容型参数（正则文本、`err` 原文）] → 本变更不扩大到既有事件，避免改变现有报表口径；在文档中记录为后续独立清理项。
- [daemon/MCP/worker 功能仍无埋点] → 明确 Non-Goal；后续若需要，应先设计跨进程遥测（或由主进程代理），避免把 GA 逻辑复制到多个进程。

## Migration Plan

- 纯增量改动：新增事件不影响旧事件与配置/数据格式，无需数据迁移。
- 回滚：按实现提交（可按功能组拆多个 `feat(ui): ...` 提交）逐组回滚即可；事件常量/分类纯函数可独立删除。
- 部署：随下一个 UI 版本发布生效；GA4 接收端沿用现有 Measure Protocol 配置，无需变更。

## Resolved Details

- `PromptWizardWindowParams` 现无 `purpose` 字段，但唯一调用方 `PromptAuthoringPanel.openWizard(purpose)` 以 `showCompanyDescription: purpose !== 'rule'` 区分；渲染层据此映射 `purpose = showCompanyDescription ? 'prompt' : 'rule'`，无需改 IPC 契约。实现时 `filter_prompt_wizard_opened` 在 `PromptAuthoringPanel.openWizard(purpose)` 点击处上报；`page/PromptWizard` 通过 `panelRef` 监听步骤变化上报 `filter_prompt_wizard_step_changed`，并在完成/取消/窗口卸载时上报 `finished` / `cancelled`（带 `purpose` 与 `step`）。
- `SkillInstaller` 的 `status` 以 `packages/ui/src/common/skillInstaller.ts` 的 `SkillToolStatus`（`installed` / `outdated` / `not-installed` / `unknown` / `appOutdated`）与 `SKILL_TOOL_IDS` 为准，上报时按原值透传。
