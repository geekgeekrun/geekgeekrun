## ADDED Requirements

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

## MODIFIED Requirements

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
