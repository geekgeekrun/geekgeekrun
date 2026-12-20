/**
 * 桌面端新增埋点的事件名与 scene 常量（OpenSpec 变更 add-feature-analytics）。
 *
 * 事件名统一 snake_case（主进程 gtag 也会把 `-` 转 `_`）；既有事件不在此列。
 * 页面里仍可直接传字面量，但单测会校验这里的清单与 spec 一致、无重复且不与既有事件重名。
 */
export const ANALYTICS_SCENES = {
  oobe: 'oobe',
  skillInstaller: 'skill-installer',
  filterAuthoring: 'filter-authoring',
  promptWizard: 'prompt-wizard',
  gascwbConfig: 'gascwb-config',
  resumeEditor: 'resume-editor',
  bootstrapSplash: 'bootstrap-splash'
} as const

export type AnalyticsScene = (typeof ANALYTICS_SCENES)[keyof typeof ANALYTICS_SCENES]

export const OOBE_ANALYTICS_EVENTS = {
  wizardOpened: 'oobe_wizard_opened',
  windowClosed: 'oobe_window_closed',
  loadFailed: 'oobe_wizard_load_failed',
  screenViewed: 'oobe_screen_viewed',
  closeClicked: 'oobe_close_clicked',
  closeConfirmCancelled: 'oobe_close_confirm_cancelled',
  skipped: 'oobe_skipped',
  browserDownloadClicked: 'oobe_browser_download_clicked',
  browserDownloadResult: 'oobe_browser_download_result',
  browserStepAdvanced: 'oobe_browser_step_advanced',
  loginLaunchClicked: 'oobe_login_launch_clicked',
  loginResult: 'oobe_login_result',
  loginSkipped: 'oobe_login_skipped',
  llmIntentSelected: 'oobe_llm_intent_selected',
  llmSkipped: 'oobe_llm_skipped',
  llmTestResult: 'oobe_llm_test_result',
  llmConfigSaved: 'oobe_llm_config_saved',
  promptGenerated: 'oobe_prompt_generated',
  searchIntentSelected: 'oobe_search_intent_selected',
  openBossSiteClicked: 'oobe_open_boss_site_clicked',
  configSaved: 'oobe_config_saved',
  configSaveFailed: 'oobe_config_save_failed',
  wizardCompleted: 'oobe_wizard_completed'
} as const

export const SKILL_INSTALLER_ANALYTICS_EVENTS = {
  scanFinished: 'skill_installer_scan_finished',
  scanFailed: 'skill_installer_scan_failed',
  actionClicked: 'skill_installer_action_clicked',
  actionFinished: 'skill_installer_action_finished',
  batchActionClicked: 'skill_installer_batch_action_clicked',
  batchActionFinished: 'skill_installer_batch_action_finished',
  openDirClicked: 'skill_installer_open_dir_clicked',
  releasePageClicked: 'skill_installer_release_page_clicked'
} as const

export const FILTER_AUTHORING_ANALYTICS_EVENTS = {
  promptGenerateFinished: 'filter_prompt_generate_finished',
  promptGenerateFailed: 'filter_prompt_generate_failed',
  promptPolishFinished: 'filter_prompt_polish_finished',
  promptPreviewApplied: 'filter_prompt_preview_applied',
  promptWizardOpened: 'filter_prompt_wizard_opened',
  promptWizardStepChanged: 'filter_prompt_wizard_step_changed',
  promptWizardFinished: 'filter_prompt_wizard_finished',
  promptWizardCancelled: 'filter_prompt_wizard_cancelled',
  rulesGenerateFinished: 'filter_rules_generate_finished',
  rulesGenerateFailed: 'filter_rules_generate_failed',
  rulesApplied: 'filter_rules_applied',
  explanationRequested: 'filter_explanation_requested',
  explanationSuccess: 'filter_explanation_success',
  explanationError: 'filter_explanation_error',
  assetDrawerOpened: 'filter_asset_drawer_opened',
  assetUsed: 'filter_asset_used',
  assetFavorited: 'filter_asset_favorited',
  assetDeleted: 'filter_asset_deleted',
  jobTypePickerOpened: 'job_type_picker_opened',
  jobTypePickerApplied: 'job_type_picker_applied',
  jobTypePickerCleared: 'job_type_picker_cleared'
} as const

export const SEARCH_AUTHORING_ANALYTICS_EVENTS = {
  searchConditionsGenerateRequested: 'filter_search_conditions_generate_requested',
  searchConditionsGenerateBlocked: 'filter_search_conditions_generate_blocked',
  searchConditionsGenerateFinished: 'filter_search_conditions_generate_finished',
  searchConditionsGenerateFailed: 'filter_search_conditions_generate_failed'
} as const

export const AI_FILTER_ANALYTICS_EVENTS = {
  mockPreviewOpenClicked: 'mock_preview_open_clicked',
  mockPreviewOpenFailed: 'mock_preview_open_failed',
  simulateRunClicked: 'simulate_run_clicked',
  simulateRunBlocked: 'simulate_run_blocked',
  simulateRunStarted: 'simulate_run_started',
  simulateRunStartFailed: 'simulate_run_start_failed',
  simulateRunFinished: 'simulate_run_finished'
} as const

export const STARTUP_ANALYTICS_EVENTS = {
  startupFailed: 'startup_failed',
  slowHintShown: 'startup_slow_hint_shown',
  retryClicked: 'startup_retry_clicked',
  forceRestartClicked: 'startup_force_restart_clicked',
  quitClicked: 'startup_quit_clicked',
  startupReady: 'startup_ready',
  enterMainFailed: 'startup_enter_main_failed'
} as const

export const RESUME_CONFIG_ANALYTICS_EVENTS = {
  resumeImportStarted: 'resume_import_started',
  resumeImportFailed: 'resume_import_failed',
  jobFilterUseResumeToggled: 'job_filter_use_resume_toggled',
  resumeGateDialogShown: 'resume_gate_dialog_shown',
  resumeGateAction: 'resume_gate_action',
  expectSalaryTypeToggled: 'expect_salary_type_toggled',
  jobFilterMatchTypeChanged: 'job_filter_match_type_changed',
  jobFilterListBatchSizeChanged: 'job_filter_list_batch_size_changed'
} as const

/** 全部新增事件名（去重清单，用于静态校验与文档对齐）。 */
export const NEW_ANALYTICS_EVENTS: readonly string[] = Object.freeze([
  ...Object.values(OOBE_ANALYTICS_EVENTS),
  ...Object.values(SKILL_INSTALLER_ANALYTICS_EVENTS),
  ...Object.values(FILTER_AUTHORING_ANALYTICS_EVENTS),
  ...Object.values(AI_FILTER_ANALYTICS_EVENTS),
  ...Object.values(STARTUP_ANALYTICS_EVENTS),
  ...Object.values(RESUME_CONFIG_ANALYTICS_EVENTS)
])
