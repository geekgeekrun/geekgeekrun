## Context

- 新增功能来自 `feature/ui` 上的两个已合入变更：
  - `search-conditions-authoring`（`0a4d69c1`）与 `refine-search-condition-combine-rows`（`8bb18a79`）：主配置页「搜索条件」卡片顶部工具区、`filter_asset_*` 的 `kind=search` 历史/收藏、主配置页与 OOBE 共用 `filter-authoring:generate-search-conditions` 的 AI 生成；
  - `reorder-auto-chat-config-sections`（`9a3f2d85`）：仅重排三张 `el-card`，不新增交互。
- 既有桌面端埋点约定：渲染层通过 `@renderer/utils/gtag` 的 `gtagRenderer`，新事件名在 `packages/ui/src/common/analyticsEvents.ts` 声明并登记到 `packages/utils/analytics/legacy-events.mjs`；带 `scene` 的事件多为既有事件，参数按调用点清理后保留。
- 主进程大模型调用统一经 `packages/utils/gpt-request.mjs` 的 `completes()`，已有 `llm_request_finished` 事件与 `purpose` 字段。

## Goals / Non-Goals

**Goals:**

- 覆盖搜索条件 AI 生成从点击、拦截到成功/失败的完整漏斗，并能区分主配置页与 OOBE 两个入口。
- 让搜索条件历史/收藏的现有 `filter_asset_*` 事件明确支持 `kind='search'`，并有单测/E2E 断言。
- 让保存配置事件能识别是否启用了非默认搜索条件。
- 把搜索条件生成的大模型调用纳入既有 LLM 埋点用途分类。

**Non-Goals:**

- 不改搜索条件生成算法、规范化规则、历史存储结构或 UI 交互。
- 不为纯布局重排新增事件，也不改既有 tooltip/输入事件。
- 不上报搜索关键词、城市名、固定组合条件内容、Prompt/筛选条件文本、模型返回文本或原始错误文本。
- 不在本次变更中新增 GA4 后台看板。

## Decisions

### D1 复用 `filter_asset_*` 事件扩展 `kind=search`

搜索条件历史/收藏复用 `FilterAssetDrawer` / `FilterAssetList` 的既有事件与触发点，只把规格中的 `kind` 枚举从 `regex | prompt` 扩展为 `regex | prompt | search`。这样与 Prompt/正则历史保持一致口径，不需要维护第三套历史事件；新增测试只补 `kind=search` 的参数断言。

### D2 搜索条件生成新增 4 个事件，并用 `surface` 区分入口

沿用 `filter_explanation_*` 的 scene + surface 约定：`scene: 'filter-authoring'`，`surface: 'config' | 'oobe_search'`。

| 事件 | 触发时机 | 参数 |
|----|---------|------|
| `filter_search_conditions_generate_requested` | 主配置页点击「通过筛选条件生成搜索条件」（含随后被大模型配置校验拦截的情况），或 OOBE 搜索条件步骤点击可用生成按钮 | `surface` |
| `filter_search_conditions_generate_blocked` | 主配置页大模型配置校验未通过，未发起生成；`reason` 区分配置无效/检查失败 | `surface`；`reason`: `'llm_config_invalid' \| 'check_failed'` |
| `filter_search_conditions_generate_finished` | IPC 返回规范化结果并应用到表单后（含返回了规范化错误项的情况） | `surface`；`duration_ms`；`job_source_enabled_count`；`search_keyword_count`；`static_condition_count`；`error_count`；`has_reasoning` |
| `filter_search_conditions_generate_failed` | IPC 抛错（含重试后失败） | `surface`；`duration_ms`；`error_code`: `'llm_config_missing' \| 'empty_response' \| 'invalid_response' \| 'llm_error' \| 'unknown'` |

- `duration_ms` 从发起 IPC 前开始计时到成功/失败返回；阻塞路径不上报耗时。
- 所有计数均为数字，布尔为 boolean，错误只上报归类码；不包含任何文本或内容。
- 错误归类集中在 `explanation-error.ts` 的 `classifySearchConditionsGenerateError()`，匹配 `LLM_CONFIG_MISSING`、`EMPTY_SEARCH_CONDITION_RESPONSE`、`SEARCH_CONDITION_RESPONSE_NOT_JSON` / `SEARCH_CONDITIONS_PAYLOAD_NOT_OBJECT`，其余非空错误归类 `llm_error`。
- 结果摘要集中在新增 `search-condition-analytics.ts` 的 `summarizeSearchConditionGeneration()`，统一计算来源启用数、关键词数、固定组合条件行数、规范化错误数与是否含推理内容。

### D3 保存配置追加 `has_custom_search_conditions`

在 `save_config_clicked` 与 `save_config_and_launch_clicked` 的参数中追加 `has_custom_search_conditions: boolean`，值为 `hasSearchConditions(pickSearchConditions(formContent.value))`，用于区分默认模板与已配置搜索条件；不新增事件，不携带关键词/组合条件内容。

### D4 LLM 调用用途分类

主进程 `filter-authoring:generate-search-conditions` 的 `completes()` 选项增加 `purpose: 'search_conditions_generate'`，使失败/成功/token 进入既有 `llm_request_finished` 事件而不是 `other`。

### D5 重排不新增事件

`reorder-auto-chat-config-sections` 只调整卡片 DOM 顺序与提示文案，用户可交互控件与事件触发点保持不变（`tooltip_show_about_job_source_ui`、`tooltip_show_about_wrongly_set_not_suit`、`crjf_type_changed` 等沿用原名）。本次不为布局调整新增事件。

## Risks / Trade-offs

- [事件名增加后注册表漏登记] → 在 `legacy-events.mjs` 登记新事件，`registry-coverage.test.mjs` 会静态扫描 UI 源码与 `analyticsEvents.ts` 常量并断言全部已登记。
- [误报敏感参数] → 只接受计数/布尔/枚举/归类错误码；单测与 E2E 断言事件不含筛选条件内容、关键词或原始错误文本。
- [两个入口重复代码导致口径分叉] → 结果摘要与错误归类抽到共享模块并单测，两处只用同一组常量与 helper。
- [旧测试对事件数量/规格路径的假设] → 不修改 `NEW_ANALYTICS_EVENTS`（仍是 `add-feature-analytics` 的 74 个事件），新增独立常量组 `SEARCH_AUTHORING_ANALYTICS_EVENTS`；修正既有 `analyticsEvents.test.ts` 指向已归档规格的路径。

## Migration Plan

无数据迁移。旧事件名与既有参数保持不变；仅追加新事件与 `save_config_*` 的追加参数。回滚时删除新事件上报与测试即可，不影响主流程。
