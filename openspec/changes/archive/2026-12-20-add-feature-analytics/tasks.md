## 1. 埋点约定与公共工具

- [x] 1.1 新增 `packages/ui/src/common/analyticsEvents.ts`（7 个 scene + 6 组共 74 个事件名常量）与 `packages/ui/src/common/oobe-analytics.ts`（OOBE 屏幕快照白名单）；`common/analyticsEvents.test.ts` 断言唯一性、snake_case、数量 74、与 spec 事件表一致、scene 取值集合
- [x] 1.2 新增错误归类纯函数：`page/ResumeEditor/import-error.ts`（`classifyResumeImportError`）、`features/filter-authoring/explanation-error.ts`（`classifyExplanationError` / `classifyRulesGenerateError`）；两者均带单测覆盖每个分支与未知输入回落 `'unknown'`
- [x] 1.3 新增调用点参数白名单断言：`BootstrapSplash`（`startup_failed` 不含 `message`/`detail`）、`FilterExplanationDialog`（错误只带 `error_code`、无 `message`）、`SkillInstaller`（只带 `tool_id`/状态计数）、`oobe/window.test.ts`（屏幕快照丢弃未知字段 `prompt`）

## 2. OOBE 配置向导埋点

- [x] 2.1 主进程 `openOobeWindow` 增加 `source: 'startup' | 'restart'`（默认 `restart`），新建窗口上报 `oobe_wizard_opened`（含 `source`、`has_agreed_agreement`、`has_valid_boss_cookie`；已有窗口复用不上报）；新增 `oobe:set-current-screen` IPC 保存最新快照；`win.on('close')` 在非程序化关闭时上报 `oobe_close_clicked { source: 'window_close', ...lastScreen }`（欢迎页拦截前也上报）；`oobe:exit-app` 上报 `oobe_close_clicked { source: 'cancel_button', ...lastScreen }` 并等待（300ms 超时）后退出；`closed` 时上报 `oobe_window_closed`（`completed`）。已更新 `OPEN_SETTING_WINDOW/ipc/index.ts`（`source: 'startup'`）、`features/oobe/ipc.ts`（`source: 'restart'`、exitApp）、preload 与类型声明；新增 `features/oobe/window.test.ts` mock `gtag` 与 `electron` 断言 3 个场景
- [x] 2.2 `page/Oobe/index.vue` 接入：`oobe_wizard_load_failed`、`oobe_screen_viewed`（含子视图去重与首次上报，并同步 `oobe:set-current-screen`）、`oobe_close_clicked`（欢迎页「暂不配置」与加载失败页「关闭窗口」按钮，`source: 'cancel_button'` + 当前屏幕/步骤）、`oobe_close_confirm_cancelled` / `oobe_skipped`（带 `source` 与 welcome 步骤字段）、`oobe_login_skipped`、`oobe_llm_skipped`；状态快照去重与白名单由 `common/analyticsEvents.test.ts` 覆盖，主进程关闭来源/步骤由 `features/oobe/window.test.ts` 覆盖
- [x] 2.3 步骤组件接入：`StepBrowser`（`oobe_browser_download_clicked` / `oobe_browser_download_result` / `oobe_browser_step_advanced`）、`StepBossLogin`（`oobe_login_launch_clicked` / `oobe_login_result`）、`StepLlmIntent`（`oobe_llm_intent_selected`）、`StepLlmConfig`（`oobe_llm_test_result` / `oobe_llm_config_saved`，含配置窗口保存与内联保存/重置覆盖）、`StepReview`（`oobe_prompt_generated` / `oobe_config_saved` / `oobe_config_save_failed`，AI 复核传 `surface="oobe_review"`）、`StepSearch`（`oobe_search_intent_selected` / `oobe_config_saved` / `oobe_config_save_failed`）；OOBE 单测 `model.test.ts` / `store.test.ts` 保持通过
- [x] 2.4 `page/Oobe/index.vue` 完成页点击「完成」时上报 `oobe_wizard_completed`（`match_type`、`llm_intent`、`search_intent`、`duration_ms`，`duration_ms` 自初始化成功起算）

## 3. Skill 安装管理埋点

- [x] 3.1 `features/SkillInstaller/store.ts` 在扫描成功/失败后上报 `skill_installer_scan_finished`（各状态计数）与 `skill_installer_scan_failed`（`scan_failed` / `unknown`），并发 scan 由既有 `scanning` 保护不重复上报；`index.test.ts` 断言计数
- [x] 3.2 `features/SkillInstaller/index.vue` 接入单行与批量操作事件：`skill_installer_action_clicked` / `skill_installer_action_finished`（install/reinstall/downgrade/delete）、`skill_installer_batch_action_clicked` / `skill_installer_batch_action_finished`、`skill_installer_open_dir_clicked`、`skill_installer_release_page_clicked`；`index.test.ts` 断言事件与参数（不含目录/错误文本）

## 4. 筛选条件创作埋点

- [x] 4.1 `features/filter-authoring/PromptAuthoringPanel.vue` 接入 `filter_prompt_generate_finished` / `filter_prompt_generate_failed`（`source`/`mode`/`warning`）、`filter_prompt_polish_finished`、`filter_prompt_preview_applied`、`filter_prompt_wizard_opened`、`filter_rules_generate_finished` / `filter_rules_generate_failed`、`filter_rules_applied`；`PromptAuthoringPanel.test.ts` 断言事件
- [x] 4.2 `page/PromptWizard/index.vue` 与 `PromptWizardPanel.vue` 接入 `filter_prompt_wizard_step_changed` / `filter_prompt_wizard_finished` / `filter_prompt_wizard_cancelled`（`purpose` 由 `showCompanyDescription` 映射；`opened` 由点击入口的 `PromptAuthoringPanel` 上报，见 design.md Resolved Details）；`PromptWizardPanel.test.ts` 保持通过
- [x] 4.3 `FilterExplanationDialog.vue` 增加 `surface?: 'config' | 'oobe_review'`（默认 `'config'`），`StepReview.vue` 传 `'oobe_review'`；接入 `filter_explanation_requested` / `filter_explanation_success` / `filter_explanation_error`（归类错误码，含 `duration_ms`/`has_reasoning`）；`FilterExplanationDialog.test.ts` 断言两种 surface 与失败分类 `reasoning_only`
- [x] 4.4 `FilterAssetDrawer.vue` / `FilterAssetList.vue` 接入 `filter_asset_drawer_opened` / `filter_asset_used` / `filter_asset_favorited` / `filter_asset_deleted`（带 `scope`/`kind`）；抽屉/列表现有测试保持通过
- [x] 4.5 `JobTypePickerDialog.vue` 增加 `surface`（默认 `'config'`，OOBE `FilterJobType.vue` 传 `'oobe'`），接入 `job_type_picker_opened` / `job_type_picker_applied` / `job_type_picker_cleared`；`JobTypePickerDialog.test.ts` 保持通过

## 5. AI 筛选验证与模拟运行埋点

- [x] 5.1 `GeekAutoStartChatWithBoss/index.vue` 接入 `mock_preview_open_clicked` / `mock_preview_open_failed`（`match_type`）
- [x] 5.2 将 `validateJobFilterMatchType` 改为返回结构化结果（`prompt_missing` / `resume_gate_cancelled` / `resume_gate_edit`），`ensureFormValidForRun` 返回 `form_invalid` / 简历拦截原因（保持现有弹窗文案与流程）；接入 `simulate_run_clicked` / `simulate_run_blocked`（覆盖 already_running、form_invalid、llm_config_invalid、llm_quota_cancelled、resume_gate_cancelled、resume_gate_edit）/ `simulate_run_started` / `simulate_run_start_failed` / `simulate_run_finished`（启动时记录 match_type，仅 `isSimulation && !restarting` 上报）；`simulate-run-guard.test.ts` 保持通过

## 6. 启动加载与失败重试埋点

- [x] 6.1 `page/BootstrapSplash/index.vue` 接入 `startup_failed`（reason/can_force/elapsed_ms，不含 message/detail）、`startup_slow_hint_shown`（仅一次）、`startup_retry_clicked`、`startup_force_restart_clicked`、`startup_quit_clicked`、`startup_ready`（总 elapsed_ms、was_slow）、`startup_enter_main_failed`；`BootstrapSplash/index.test.ts` 断言事件与脱敏参数

## 7. 简历库与配置页新控件埋点

- [x] 7.1 `page/ResumeEditor/index.vue` 接入 `resume_import_started`（file_count）与 `resume_import_failed`（归类错误码），成功路径仍只沿用既有 `resume_imported`；归类单测 `import-error.test.ts` 通过
- [x] 7.2 配置页接入 `job_filter_use_resume_toggled`、`resume_gate_dialog_shown`、`resume_gate_action`（含 10 秒自动继续 `auto_continue` 与 cancel/edit/continue）；保持 `validateJobFilterMatchType` 既有交互行为
- [x] 7.3 配置页接入 `expect_salary_type_toggled`、`job_filter_match_type_changed`（用 `@tab-click` 仅记录用户点击）、`job_filter_list_batch_size_changed`（上报规范化后的数值）

## 8. 验证与收尾

- [x] 8.1 在独立验收环境执行定向单测：`common/analyticsEvents.test.ts`、`oobe/window.test.ts`、`import-error.test.ts`、`explanation-error.test.ts`、`BootstrapSplash/index.test.ts`、`SkillInstaller/index.test.ts`、`filter-authoring` 6 个相关测试、`simulate-run-guard.test.ts`、OOBE `model/store` 测试，共 15 个测试文件全部通过；`typecheck:node` / `typecheck:web` 输出中改动文件无新增类型错误（仅保留既有历史错误）
- [x] 8.2 按仓库约定对受影响的 UI 改动跑相关 E2E（精确 `-g` 匹配，不跑全量）：`build:unpack` 后通过 `oobe-onboarding.spec.ts`（欢迎页关闭确认取消）、`auto-chat-config.spec.ts`（多计薪方式勾选、筛选方式标签切换）、`skill-installer.spec.ts`（状态展示与行内操作）、`startup-loading.spec.ts`（启动失败与重试）各 1 条用例
- [x] 8.3 `openspec validate add-feature-analytics --strict` 通过；实现偏差（`PromptWizard` opened 归属）已回写 `design.md` / 本 `tasks.md`
