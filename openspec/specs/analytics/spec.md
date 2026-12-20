# analytics Specification

## Purpose
为牛人快跑桌面端（Electron 主进程与渲染进程）定义统一的 GA4 埋点约定与隐私边界，并规定自 `c4ebdb08` 以来新增功能（OOBE 配置向导、Skill 安装管理、筛选条件创作、AI 筛选验证与模拟运行、启动加载与重试、多简历库补充、配置页新控件）必须上报的事件、触发时机与参数白名单。

## Requirements

### Requirement: 桌面端埋点统一约定与隐私边界

所有桌面端埋点 SHALL 复用现有 GA4 通道：主进程直接调用 `packages/ui/src/main/utils/gtag` 的 `gtag(name, params)`；渲染进程 SHALL 通过 `gtagRenderer(name, params)` 经 `gtag` IPC 转发，并由主进程附加 `electron_log_source: 'renderer'`。本能力下的新增事件 MUST NOT 引入其他上报通道、SDK 或网络依赖，且上报 MUST 为 fire-and-forget：上报失败或被网络拒绝 MUST NOT 阻塞 UI、改变业务流程返回值或抛出到未捕获异常。

事件名 MUST 为 `snake_case`，只含小写字母、数字、下划线（`gtag` 会把 `-` 转为 `_`）。既有事件的事件名、触发语义与既有参数 MUST 保持不变，MUST NOT 在本变更中重命名、删除或改写其业务分流；后续变更可按独立规范为既有事件追加非敏感字段（如求职平台标识 `recruitPlatform`）。新增事件 MUST NOT 与既有事件重名。

渲染进程新增事件 MUST 通过所在模块的局部 `gtagRenderer` 包装携带 `scene` 参数，取值为以下之一：`oobe`、`skill-installer`、`filter-authoring`、`prompt-wizard`、`gascwb-config`、`resume-editor`、`bootstrap-splash`。主进程新增事件以事件名前缀表明来源，可选携带 `scene`。

新增事件的参数值 MUST 只包含字符串、数字、布尔、null/undefined 或它们的有限枚举/计数；MUST NOT 上报以下任何内容：简历正文或其字段值、职位名称/描述/公司名/链接、筛选条件或 Prompt 文本、模型 Base URL 的完整路径或 query、API Secret / Cookie / 任何凭据、用户本机目录的完整路径、原始异常消息或堆栈、`encryptJobId` 等可关联用户的业务标识。错误场景 MUST 只上报归类后的 `error_code`（本规范中各事件列出的枚举，无法归类时用 `unknown`），MUST NOT 上报原始错误文本。

#### Scenario: 渲染层事件经主进程转发并规范化名称

- **WHEN** 渲染层调用 `gtagRenderer('filter-prompt-preview-applied', params)` 上报带连字符的事件
- **THEN** 主进程收到的 `name` 经 `gtag` 转为 `filter_prompt_preview_applied`，参数合并公共参数（`app_version`、`app_build_hash`、`os_info`、`t`）、渲染层附加的 `scene` 以及 `electron_log_source: 'renderer'` 后上报
- **AND** 渲染层原有的 `screen_w` / `screen_h` / `screen_dpr` 仍随参数透传

#### Scenario: 新增事件不泄露敏感内容与原始错误

- **WHEN** 某个新增事件在失败路径被上报
- **THEN** 其参数只包含 `error_code` 等有限枚举与计数，不包含原始 `Error.message`、Prompt/筛选条件文本、简历或职位内容、密钥与本机路径

#### Scenario: 埋点失败不影响主流程

- **WHEN** GA4 `fetch` 抛出网络异常或 IPC 发送失败
- **THEN** 业务代码继续正常执行并返回原有结果，不出现未处理异常或界面卡死

#### Scenario: 既有事件保持稳定

- **WHEN** 本变更实现完成
- **THEN** 既有事件（如 `new_chat_startup`、`job_marked_as_not_suit`、`save_config_clicked`、`config_saved`、`resume_switched`、`oobe_restart_clicked`、`open_skill_installer_clicked`、`bootstrap_mounted`、`update_found` 等）的名称与触发语义与变更前一致
- **AND** 后续追加的非敏感字段（如 `recruitPlatform`）按独立规范登记，不视为改写既有事件

### Requirement: 求职平台标识参数

`new_chat_startup` 与 `job_marked_as_not_suit` SHALL 携带 `recruitPlatform` 参数，用于标识职位来源的求职平台。取值 MUST 限定为 `'boss' | 'liepin' | 'linkedin'`：`boss` 表示 BOSS 直聘，`liepin` 表示猎聘，`linkedin` 表示领英。当前 BOSS 直聘的自动开聊 worker（`GtagPlugin`）与手动逛页面（`LAUNCH_BOSS_SITE`）两条路径 MUST 上报 `'boss'`。该参数是既有事件的追加字段，MUST NOT 修改事件名、既有参数或触发语义；新增平台接入时 MUST 使用共享常量 `packages/utils/analytics/recruit-platform.mjs` 中的对应取值，不得自造字符串。

#### Scenario: 自动开聊与手动浏览上报平台标识

- **WHEN** 用户在 BOSS 直聘自动开聊或手动逛页面完成一次开聊或标记不合适
- **THEN** 对应的 `new_chat_startup` / `job_marked_as_not_suit` 事件携带 `recruitPlatform: 'boss'`
- **AND** 事件名称、触发时机与其它既有参数保持不变

#### Scenario: 其它平台取值约束

- **WHEN** 后续接入猎聘或领英平台
- **THEN** 对应开聊/标记不合适事件的 `recruitPlatform` 分别上报 `'liepin'` / `'linkedin'`
- **AND** 不得上报枚举之外的平台标识

### Requirement: OOBE 配置向导埋点

配置向导 SHALL 上报从打开来源到完成/跳过/中途关闭的完整漏斗，同时覆盖浏览器、登录、大模型、Prompt 生成、搜索条件等关键步骤的显式操作。所有事件参数 MUST 遵守统一隐私边界，不包含用户选择的具体城市名、公司名、职位名称、Prompt 文本或登录凭据。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `oobe_wizard_opened` | 主进程打开向导窗口时（首次启动自动入口与左侧导航手动重开都上报；已有窗口复用聚焦时不重复上报） | `source`: `'startup' \| 'restart'`；`has_agreed_agreement`: boolean；`has_valid_boss_cookie`: boolean |
| `oobe_window_closed` | 向导窗口关闭时（主进程 `closed` 回调） | `completed`: boolean（经完成/跳过正常关闭为 true，直接关窗为 false） |
| `oobe_wizard_load_failed` | 初始化状态（`getInitialState`）加载失败 | `error_code`: `'init_failed'` |
| `oobe_screen_viewed` | 首次加载成功展示屏幕后，以及每次屏幕或屏幕内子视图（大模型选择/表单、搜索询问/表单）切换后上报一次 | `screen_key`（如 `welcome`、`browser`、`filters.salary`、`review`、`search`、`done`）；`step_key`；`screen_index`（从 0 起）；`step_index`（从 0 起）；`sub_view`（仅多视图屏幕：`'choice' \| 'form' \| 'question'`，可选） |
| `oobe_close_clicked` | 用户点击窗口右上角关闭按钮，或界面上的取消/退出按钮（欢迎页「暂不配置，直接进入主界面」、协议页「不同意并退出」、加载失败页「关闭窗口」）的那一刻 | `source`: `'window_close' \| 'cancel_button'`；`screen_key`（如 `welcome`、`filters.salary`、`agreement`；加载中/加载失败时为 `'boot'` / `'boot_error'`）；`step_key`（如 `welcome`、`browser`、`filters`、`agreement`）；`step_index`（从 0 起）；`sub_view`（多视图屏幕：`'choice' \| 'form' \| 'question'`，可选）；加载中/加载失败时不带 `step_key`/`step_index` |
| `oobe_close_confirm_cancelled` | 欢迎页关闭确认框点击「取消」留在向导 | `source`: `'window_close' \| 'cancel_button'`；`screen_key`: `'welcome'`；`step_key`: `'welcome'`；`step_index` |
| `oobe_skipped` | 欢迎页关闭确认后确认跳过，成功写入完成标志并关闭窗口 | `source`: `'window_close' \| 'cancel_button'`；`screen_key`: `'welcome'`；`step_key`: `'welcome'`；`step_index` |
| `oobe_browser_download_clicked` | 浏览器步骤点击下载浏览器按钮 | 无 |
| `oobe_browser_download_result` | 浏览器下载流程结束 | `ok`: boolean |
| `oobe_browser_step_advanced` | 从浏览器步骤离开（点击下一步/使用该浏览器/跳过） | `has_browser`: boolean |
| `oobe_login_launch_clicked` | 登录步骤点击「打开 BOSS 直聘网站」或「重新登录」 | `relogin`: boolean |
| `oobe_login_result` | 登录流程返回 | `ok`: boolean |
| `oobe_login_skipped` | 未登录状态下离开登录步骤（点击「跳过，稍后登录」/下一步） | 无 |
| `oobe_llm_intent_selected` | 大模型使用意愿步骤选择使用/暂不使用 | `intent`: `'yes' \| 'no'` |
| `oobe_llm_skipped` | 多模型选择页点击「跳过」保留现有配置 | 无 |
| `oobe_llm_test_result` | 大模型步骤点击「测试」并得到结果 | `ok`: boolean |
| `oobe_llm_config_saved` | 大模型步骤保存成功 | `mode`: `'save' \| 'overwrite'` |
| `oobe_prompt_generated` | 确认页 AI 匹配模式生成/重新生成 Prompt 完成 | `mode`: `'llm' \| 'local'`（`llm` 表示模型润色成功，`local` 表示失败回落本地草稿）；`fallback`: boolean；`warning`: boolean |
| `oobe_search_intent_selected` | 搜索条件询问页选择任一选项 | `intent`: `'setup' \| 'skip'` |
| `oobe_open_boss_site_clicked` | 搜索条件步骤点击副标题「点击此处」打开 BOSS 职位推荐页 | 无 |
| `oobe_config_saved` | 确认页「保存并继续」或搜索条件表单页「保存并完成」写入 `boss.json` 成功 | `screen_key`: `'review' \| 'search'`；`match_type`: `'regex' \| 'ai'`；`llm_intent`: `'yes' \| 'no' \| 'unset'` |
| `oobe_config_save_failed` | 上述任一处保存失败 | `screen_key`: `'review' \| 'search'`；`error_code`: `'write_failed' \| 'history_failed' \| 'unknown'` |
| `oobe_wizard_completed` | 完成页点击「完成」触发 `finishWizard` | `match_type`: `'regex' \| 'ai'`；`llm_intent`: `'yes' \| 'no' \| 'unset'`；`search_intent`: `'yes' \| 'no' \| 'unset'`；`duration_ms`: number（自向导初始化成功到点击完成的毫秒数） |

向导确认页的「AI 复核」不单独定义事件：复用筛选条件解读事件并携带 `surface: 'oobe_review'`（见筛选条件创作埋点）。

#### Scenario: 首次启动向导打开记录来源

- **WHEN** 应用首次启动、无完成标志，主进程通过 `pre-enter-setting-ui` 打开向导窗口
- **THEN** 主进程上报 `oobe_wizard_opened`，`source` 为 `'startup'`，`has_agreed_agreement` 与 `has_valid_boss_cookie` 反映打开时读到的实际状态
- **AND** 用户从左侧导航「配置向导」再次打开时上报 `oobe_wizard_opened`，`source` 为 `'restart'`

#### Scenario: 屏幕切换逐屏上报

- **WHEN** 向导从欢迎页依次进入协议、浏览器、登录、求职期望子屏与确认页，并在完成页点击「完成」
- **THEN** 每次屏幕变化各上报一次 `oobe_screen_viewed`，包含对应的 `screen_key`、`step_key` 与索引
- **AND** 在确认页点击完成后上报 `oobe_wizard_completed`，包含 `match_type`、`llm_intent`、`search_intent` 与 `duration_ms`

#### Scenario: 关闭/取消时记录来源与所在步骤

- **WHEN** 用户在第 7 步求职期望的薪资子屏（`screen_key: 'filters.salary'`、`step_key: 'filters'`）点击窗口右上角关闭按钮
- **THEN** 主进程立即上报 `oobe_close_clicked`，`source` 为 `'window_close'`，并带 `screen_key: 'filters.salary'`、`step_key: 'filters'`、`step_index: 6`
- **AND** 窗口随后关闭，主进程上报 `oobe_window_closed`，`completed` 为 false

#### Scenario: 取消按钮与窗口关闭按钮可区分

- **WHEN** 用户在欢迎页点击「暂不配置，直接进入主界面」按钮，或在协议页点击「不同意并退出」，或在加载失败页点击「关闭窗口」
- **THEN** 上报 `oobe_close_clicked`，`source` 为 `'cancel_button'`，并携带当前 `screen_key` 与（若已进入步骤）`step_key`/`step_index`/`sub_view`
- **AND** 同为该页面时点击窗口右上角关闭按钮，上报的 `source` 为 `'window_close'`，其余步骤字段一致，可按来源与步骤分别统计

#### Scenario: 欢迎页关闭确认与跳过

- **WHEN** 用户在欢迎页点击「暂不配置，直接进入主界面」或窗口右上角关闭按钮，在确认框点击「确认」后写入完成标志并关闭窗口
- **THEN** 上报 `oobe_close_clicked` 后依次上报 `oobe_skipped`（`source` 与触发关闭的入口一致，`screen_key: 'welcome'`、`step_key: 'welcome'`），窗口关闭时 `oobe_window_closed` 的 `completed` 为 true
- **AND** 在确认框点击「取消」时上报 `oobe_close_confirm_cancelled`（带 `source`、`screen_key: 'welcome'`、`step_key: 'welcome'`），不关闭窗口、不上报 `oobe_skipped`
- **AND** 用户未做任何完成/跳过操作直接关闭向导窗口时，不上报 `oobe_skipped`，最终只上报 `oobe_close_clicked` 与 `oobe_window_closed`（`completed: false`）

#### Scenario: 配置保存与失败上报脱敏错误码

- **WHEN** 确认页保存 `boss.json` 成功
- **THEN** 上报 `oobe_config_saved`，参数只含 `screen_key`、`match_type`、`llm_intent`
- **AND** 保存失败时上报 `oobe_config_save_failed`，只含 `screen_key` 与归类后的 `error_code`，不含原始错误消息或配置内容

### Requirement: Skill 安装管理埋点

Skill 安装管理 SHALL 上报扫描结果、单行与批量操作、操作结果、打开目录与跳转新版应用；`open_skill_installer_clicked`（导航入口点击）沿用既有事件，不重复新增入口事件。`tool_id` MUST 为固定的工具标识枚举值，不得上报用户目录路径或文件内容。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `skill_installer_scan_finished` | 打开对话框或操作完成后的扫描成功返回 | `tool_count`；`installed_count`；`outdated_count`；`not_installed_count`；`unknown_count`；`app_outdated_count`（均为 number） |
| `skill_installer_scan_failed` | 扫描 IPC 抛错或返回空结果 | `error_code`: `'scan_failed' \| 'unknown'` |
| `skill_installer_action_clicked` | 单行点击安装/升级/重装/降级覆盖/删除且通过前置确认后 | `action`: `'install' \| 'reinstall' \| 'downgrade' \| 'delete'`；`tool_id`；`status`（点击时该工具状态枚举） |
| `skill_installer_action_finished` | 上述单行操作完成 | `action`；`tool_id`；`ok`: boolean |
| `skill_installer_batch_action_clicked` | 点击「一键安装/重装/升级」或「一键删除」 | `action`: `'install' \| 'delete'`；`tool_count`: number；`tool_ids`: string（逗号分隔的固定工具标识） |
| `skill_installer_batch_action_finished` | 批量操作完成 | `action`；`total`: number；`success`: number；`failed`: number |
| `skill_installer_open_dir_clicked` | 点击「打开Skill目录」并得到结果 | `tool_id`；`ok`: boolean |
| `skill_installer_release_page_clicked` | 点击「下载新版应用」打开 release 页 | `tool_id` |

#### Scenario: 扫描结果汇总上报

- **WHEN** 用户打开 Skill 安装管理对话框并完成扫描
- **THEN** 上报 `skill_installer_scan_finished`，各状态计数之和等于 `tool_count`
- **AND** 扫描失败时上报 `skill_installer_scan_failed`，不伪造计数

#### Scenario: 单行操作与批量操作均有开始和结果事件

- **WHEN** 用户对某个工具点击「安装」且成功
- **THEN** 依次上报 `skill_installer_action_clicked`（`action: 'install'`、对应 `tool_id` 与点击时状态）和 `skill_installer_action_finished`（`ok: true`）
- **AND** 用户勾选多个工具点击批量安装时，上报 `skill_installer_batch_action_clicked` 与携带 `total`/`success`/`failed` 的 `skill_installer_batch_action_finished`

#### Scenario: 不泄露目录与错误文本

- **WHEN** 打开 Skill 目录失败或安装失败
- **THEN** 相关事件只上报 `ok: false`，不上报目录绝对路径或原始错误文本

### Requirement: 筛选条件创作埋点

Prompt 生成、Prompt 向导、Prompt→正则生成、筛选条件解读、历史/收藏抽屉与职位类型选择器 SHALL 上报操作与结果事件。事件参数 MUST NOT 包含 Prompt 文本、生成的正则/字符串内容或解读正文；解读事件 MUST 通过 `surface` 区分配置页入口（`'config'`）与 OOBE 确认页 AI 复核（`'oobe_review'`）。搜索条件历史/收藏复用同一组 `filter_asset_*` 事件，`kind` 还支持 `'search'`。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `filter_prompt_generate_finished` | Prompt 生成（本地草稿或向导条件）返回 | `source`: `'form' \| 'wizard'`；`mode`: `'local' \| 'llm'`；`warning`: boolean |
| `filter_prompt_generate_failed` | Prompt 生成抛错 | `source`；`mode`；`error_code`: `'unknown'` |
| `filter_prompt_polish_finished` | 预览对话框点击「AI 润色」结束 | `ok`: boolean |
| `filter_prompt_preview_applied` | 预览对话框点击「应用到 Prompt」 | `source`: `'form' \| 'wizard'` |
| `filter_prompt_wizard_opened` | 点击「用向导生成 Prompt / 用向导生成Prompt」打开独立向导窗口 | `purpose`: `'prompt' \| 'rule'` |
| `filter_prompt_wizard_step_changed` | 向导步骤切换（下一步/上一步） | `purpose`；`step`: number（从 0 起） |
| `filter_prompt_wizard_finished` | 向导点击完成并提交条件 | `purpose` |
| `filter_prompt_wizard_cancelled` | 向导点击取消或关闭窗口 | `purpose`；`step`: number（取消时所在步骤） |
| `filter_rules_generate_finished` | Prompt→正则生成返回（无论是否含无效字段） | `field_count`: number；`error_count`: number；`has_reasoning`: boolean |
| `filter_rules_generate_failed` | Prompt→正则生成抛错 | `error_code`: `'llm_config_missing' \| 'llm_error' \| 'unknown'` |
| `filter_rules_applied` | 正则预览对话框点击「应用到表单」 | `field_count`: number |
| `filter_explanation_requested` | 打开筛选条件解读对话框并发起请求 | `surface`: `'config' \| 'oobe_review'` |
| `filter_explanation_success` | 解读最终返回成功 | `surface`；`duration_ms`: number；`has_reasoning`: boolean |
| `filter_explanation_error` | 解读失败（含重试后仍失败） | `surface`；`error_code`: `'llm_config_missing' \| 'empty_explanation' \| 'reasoning_only' \| 'truncated' \| 'unknown'` |
| `filter_asset_drawer_opened` | 打开历史记录或收藏抽屉 | `scope`: `'history' \| 'favorite'`；`kind`: `'regex' \| 'prompt' \| 'search'` |
| `filter_asset_used` | 在抽屉中点击「使用/回填」某条记录 | `scope`；`kind` |
| `filter_asset_favorited` | 在历史记录中点击「收藏」成功 | `kind` |
| `filter_asset_deleted` | 确认删除一条历史/收藏成功 | `scope`；`kind` |
| `job_type_picker_opened` | 打开职位类型选择器 | `surface`: `'config' \| 'oobe'` |
| `job_type_picker_applied` | 在选择器点击确定应用正则 | `surface`；`selected_count`: number |
| `job_type_picker_cleared` | 在选择器点击清空选择 | `surface` |

#### Scenario: 配置页与 OOBE 的 AI 复核可区分

- **WHEN** 用户在配置页点击「使用大模型解读筛选条件」
- **THEN** 打开对话框时上报 `filter_explanation_requested`（`surface: 'config'`），成功时上报 `filter_explanation_success`（`surface: 'config'`）
- **AND** 用户在 OOBE 确认页点击「AI 复核」时对应事件携带 `surface: 'oobe_review'`，两种来源均可单独统计

#### Scenario: 解释失败按类别上报

- **WHEN** 模型只返回推理内容导致解读失败
- **THEN** 上报 `filter_explanation_error`，`error_code` 为 `'reasoning_only'`，不包含模型返回文本或原始错误消息

#### Scenario: 筛选历史回填与收藏事件完整

- **WHEN** 用户在历史抽屉对一条 Prompt 历史依次执行回填与收藏，随后删除一条记录
- **THEN** 分别上报 `filter_asset_drawer_opened`、`filter_asset_used`、`filter_asset_favorited`、`filter_asset_deleted`，参数只含 `scope`/`kind` 枚举

### Requirement: AI 筛选验证与模拟运行埋点

筛选条件测试（mock 预览）与「用当前配置模拟运行」SHALL 上报入口点击、拦截原因、启动与结束事件。模拟运行事件 MUST 在参数中携带启动时的匹配方式；结束事件只在模拟运行 worker 退出且不是退避重启时上报，不得与真实开聊结束混淆。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `mock_preview_open_clicked` | 点击「测试筛选条件」 | `match_type`: `'regex' \| 'ai'` |
| `mock_preview_open_failed` | 打开 mock 预览失败 | `match_type`；`error_code`: `'open_failed' \| 'unknown'` |
| `simulate_run_clicked` | 点击「用当前配置模拟运行」 | `match_type` |
| `simulate_run_blocked` | 模拟运行在启动前被拦截（未进入启动） | `reason`: `'already_running' \| 'form_invalid' \| 'llm_config_invalid' \| 'llm_quota_cancelled' \| 'resume_gate_cancelled' \| 'resume_gate_edit'` |
| `simulate_run_started` | 主进程接受模拟运行请求（非 alreadyRunning） | `match_type` |
| `simulate_run_start_failed` | 模拟运行启动 IPC 抛错 | `match_type`；`error_code`: `'launch_failed' \| 'unknown'` |
| `simulate_run_finished` | 模拟运行 worker 退出且 `restarting` 为 false | `match_type`（启动时记录） |

#### Scenario: 模拟运行启动与结束成对上报

- **WHEN** 用户在 AI 匹配模式下点击「用当前配置模拟运行」，通过配置、额度和简历校验后启动成功，随后任务正常结束
- **THEN** 依次上报 `simulate_run_clicked`（`match_type: 'ai'`）、`simulate_run_started`（`match_type: 'ai'`）与 `simulate_run_finished`（`match_type: 'ai'`）
- **AND** worker 因退避重启而退出时不上报 `simulate_run_finished`

#### Scenario: 拦截原因可归类

- **WHEN** 用户在模拟运行额度确认框中点击取消
- **THEN** 上报 `simulate_run_blocked`，`reason` 为 `'llm_quota_cancelled'`，不上报 `simulate_run_started`

#### Scenario: 测试筛选条件入口上报

- **WHEN** 用户在正则模式点击「测试筛选条件」并成功打开 mock 预览
- **THEN** 上报 `mock_preview_open_clicked`，`match_type` 为 `'regex'`

### Requirement: 启动加载与失败重试埋点

启动页（`BootstrapSplash`）SHALL 在既有 `bootstrap_mounted` 之外，上报启动失败、慢启动提示、用户操作与最终就绪。参数 MUST NOT 包含主进程错误详情 `detail`（可能含本机路径或命令输出）。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `startup_failed` | `startup.wait` / `retry` / `forceRestart` 返回 `ok: false` 或 IPC 抛错进入错误态 | `reason`: `DaemonLaunchFailureReason`（`'timeout' \| 'spawn-exit' \| 'spawn-error' \| 'unresponsive' \| 'unavailable'`）；`can_force`: boolean；`elapsed_ms`: number（自当前启动页开始等待起） |
| `startup_slow_hint_shown` | 超过 3 秒仍未就绪并展示「仍在启动」提示 | `elapsed_ms`: number |
| `startup_retry_clicked` | 错误态点击「重试」 | `reason`（当前失败原因） |
| `startup_force_restart_clicked` | 错误态确认「强制重启」 | `reason` |
| `startup_quit_clicked` | 错误态点击「退出」 | `reason` |
| `startup_ready` | `pre-enter-setting-ui` 返回、即将进入主面板前 | `elapsed_ms`: number（自启动页挂载起）；`was_slow`: boolean |
| `startup_enter_main_failed` | 进入主面板过程（`pre-enter-setting-ui` 之外的异常导致）失败 | `error_code`: `'enter_main_failed' \| 'unknown'` |

#### Scenario: 启动失败后重试成功

- **WHEN** 守护进程首次启动超时，用户在错误态点击「重试」后启动成功并进入主面板
- **THEN** 依次上报 `startup_failed`（`reason: 'timeout'`、`can_force` 反映实际值、含 `elapsed_ms`）、`startup_retry_clicked`（`reason: 'timeout'`）与 `startup_ready`（含总 `elapsed_ms` 与 `was_slow`）
- **AND** 任何事件均不包含主进程返回的 `detail` 或 `message` 原文

#### Scenario: 慢启动提示只上报一次

- **WHEN** 启动超过 3 秒仍处于 loading
- **THEN** 上报一次 `startup_slow_hint_shown`

### Requirement: 多简历库与配置页新控件补充埋点

多简历库沿用既有 `resume_*` 事件（`resume_added`、`resume_switched`、`resume_imported`、`resume_enabled_toggled`、`resume_library_load_failed`、编辑器增删改移等），本变更只补齐导入失败、AI 匹配使用简历开关、运行前简历拦截对话框，以及配置页新增控件的事件。既有 `resume_imported`、`resume_switched` 等事件 MUST NOT 修改。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `resume_import_started` | 简历维护页点击导入并开始解析文件 | `file_count`: number |
| `resume_import_failed` | 简历文件解析/导入失败 | `error_code`: `'too_many_resumes' \| 'unsupported_file' \| 'too_many_files' \| 'file_too_large' \| 'no_files' \| 'parse_failed' \| 'network' \| 'unknown'` |
| `job_filter_use_resume_toggled` | 配置页「使用简历进行匹配」复选框变更 | `enabled`: boolean |
| `resume_gate_dialog_shown` | 运行/保存前检测到启用简历不可用并弹出拦截对话框 | `reason`: `'no_enabled_resume' \| 'invalid_resume'` |
| `resume_gate_action` | 用户对拦截对话框做出选择，或 10 秒倒计时自动继续 | `action`: `'continue' \| 'edit' \| 'cancel' \| 'auto_continue'`；`reason`: `'no_enabled_resume' \| 'invalid_resume'` |
| `expect_salary_type_toggled` | 配置页计薪方式复选框勾选变化 | `type`: 数字 `SalaryType` 枚举值；`checked`: boolean |
| `job_filter_match_type_changed` | 配置页切换字符串/正则匹配与 AI 匹配标签 | `value`: `'regex' \| 'ai'` |
| `job_filter_list_batch_size_changed` | 配置页「每次分析职位数」提交为有效值 | `value`: number |

#### Scenario: 简历导入失败上报分类错误码

- **WHEN** 用户导入超过上限份数导致导入失败
- **THEN** 上报 `resume_import_failed`，`error_code` 为 `'too_many_resumes'`
- **AND** 上报内容不包含文件名、文件内容或原始错误消息

#### Scenario: 简历拦截对话框动作可追踪

- **WHEN** AI 匹配已勾选「使用简历进行匹配」但没有任何启用简历，用户触发运行时弹出拦截对话框，用户点击「去维护简历」
- **THEN** 上报 `resume_gate_dialog_shown`（`reason: 'no_enabled_resume'`）与 `resume_gate_action`（`action: 'edit'`、`reason: 'no_enabled_resume'`）
- **AND** 10 秒无操作自动继续时上报 `resume_gate_action`，`action` 为 `'auto_continue'`

#### Scenario: 配置页新控件变更上报

- **WHEN** 用户在配置页勾选「兼职 - 按日计薪」并从正则匹配切到 AI 匹配
- **THEN** 上报 `expect_salary_type_toggled`（对应 `SalaryType` 数值与 `checked: true`）与 `job_filter_match_type_changed`（`value: 'ai'`）

### Requirement: 搜索条件创作埋点

搜索条件 AI 生成（`filter-authoring:generate-search-conditions`）在主配置页与 OOBE 搜索条件步骤的两个入口 SHALL 上报请求、拦截、成功与失败事件，并通过 `surface` 区分入口（`'config'` / `'oobe_search'`）。事件 MUST 使用 `scene: 'filter-authoring'`，参数 MUST 只包含入口、布尔、计数、耗时与归类错误码，MUST NOT 包含筛选条件内容、搜索关键词、城市名、公司名、固定组合条件文本、模型输出或原始错误文本。

主配置页保存事件 `save_config_clicked` 与 `save_config_and_launch_clicked` SHALL 追加 `has_custom_search_conditions: boolean`，表示当前搜索条件是否与产品默认模板不同；既有事件名与其它参数 MUST 保持不变。

现有搜索条件历史/收藏继续复用 `filter_asset_drawer_opened`、`filter_asset_used`、`filter_asset_favorited`、`filter_asset_deleted`，其 `kind` 枚举扩展为 `'regex' \| 'prompt' \| 'search'`。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `filter_search_conditions_generate_requested` | 主配置页点击「通过筛选条件生成搜索条件」（包括随后被大模型配置校验拦截的情况），或 OOBE 搜索条件步骤点击可用的生成按钮 | `surface`: `'config' \| 'oobe_search'` |
| `filter_search_conditions_generate_blocked` | 主配置页大模型配置校验未通过，未发起生成 | `surface`: `'config' \| 'oobe_search'`；`reason`: `'llm_config_invalid' \| 'check_failed'` |
| `filter_search_conditions_generate_finished` | 生成 IPC 返回并应用到表单后（含返回规范化错误项） | `surface`；`duration_ms`: number；`job_source_enabled_count`: number；`search_keyword_count`: number；`static_condition_count`: number；`error_count`: number；`has_reasoning`: boolean |
| `filter_search_conditions_generate_failed` | 生成 IPC 抛错（含重试后失败） | `surface`；`duration_ms`: number；`error_code`: `'llm_config_missing' \| 'empty_response' \| 'invalid_response' \| 'llm_error' \| 'unknown'` |

主进程生成调用 MUST 通过 `completes()` 携带 `purpose: 'search_conditions_generate'`，以便既有 `llm_request_finished` 按用途统计模型调用与 token。

#### Scenario: 配置页点击生成但大模型配置不可用

- **WHEN** 用户在未配置可用大模型的主配置页点击「通过筛选条件生成搜索条件」，在引导确认框点击取消
- **THEN** 上报 `filter_search_conditions_generate_requested` 与 `filter_search_conditions_generate_blocked`，二者的 `surface` 均为 `'config'`，后者 `reason` 为 `'llm_config_invalid'`
- **AND** 不上报 `filter_search_conditions_generate_finished` 或 `filter_search_conditions_generate_failed`

#### Scenario: 配置页生成成功并应用

- **WHEN** 用户在主配置页点击生成，模型返回规范化后的搜索条件（启用 2 个职位来源、1 个搜索关键词、2 条固定组合条件、0 条规范化错误）
- **THEN** 依次上报 `filter_search_conditions_generate_requested`（`surface: 'config'`）与 `filter_search_conditions_generate_finished`（`surface: 'config'`、`duration_ms`、`job_source_enabled_count: 2`、`search_keyword_count: 1`、`static_condition_count: 2`、`error_count: 0`、`has_reasoning` 为 boolean）
- **AND** 事件参数中不出现具体城市名、搜索关键词、职位来源内容或模型返回文本

#### Scenario: 配置页生成失败只上报归类错误码

- **WHEN** 生成 IPC 抛出异常（模型请求失败或返回无法解析）
- **THEN** 上报 `filter_search_conditions_generate_failed`，`surface: 'config'`，包含 `duration_ms` 与归类后的 `error_code`，不包含原始 `Error.message`
- **AND** 若错误为空响应记为 `'empty_response'`，非 JSON/非对象响应记为 `'invalid_response'`，缺少模型配置记为 `'llm_config_missing'`，其余记为 `'llm_error'` 或 `'unknown'`

#### Scenario: OOBE 搜索条件步骤生成

- **WHEN** 用户在 OOBE 搜索条件步骤点击「通过筛选条件生成搜索条件」，生成成功或失败
- **THEN** 上报 `filter_search_conditions_generate_requested` 与对应的 `filter_search_conditions_generate_finished` 或 `filter_search_conditions_generate_failed`，三者 `surface` 均为 `'oobe_search'`
- **AND** 失败时不包含模型返回文本或原始错误消息

#### Scenario: 搜索条件历史/收藏带 search 类型上报

- **WHEN** 用户打开搜索条件历史/收藏抽屉，回填或收藏一条搜索条件记录，或删除一条搜索条件历史
- **THEN** 分别上报 `filter_asset_drawer_opened`、`filter_asset_used`、`filter_asset_favorited`、`filter_asset_deleted`，参数中的 `kind` 为 `'search'`，参数只含 `scope`/`kind` 枚举

#### Scenario: 保存配置区分是否配置了自定义搜索条件

- **WHEN** 用户在配置了非默认搜索条件（如搜索关键词或固定组合条件）后点击「仅保存配置」或「保存配置，并开始求职！」
- **THEN** 对应保存点击事件包含 `has_custom_search_conditions: true`
- **AND** 使用默认搜索条件保存时该字段为 `false`，且事件不包含搜索关键词或组合条件文本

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

既有事件 MUST 保留事件名与触发语义，但以下敏感/不稳定参数 MUST 清理并按安全替代参数替换：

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
