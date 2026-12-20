## Why

`feature/ui` 在既有埋点基线（`81518505`）之后新增了两组有用户交互的功能，现有埋点还没有完整覆盖：

- **搜索条件创作**（`search-conditions-authoring`，提交 `0a4d69c1`，规格细化 `8bb18a79`）：主配置页新增「通过筛选条件生成搜索条件」及搜索条件类型的历史/收藏抽屉，OOBE 搜索条件步骤新增生成按钮，并在向导覆盖旧配置前把旧搜索条件写入历史。
- **自动开聊配置页卡片重排**（`reorder-auto-chat-config-sections`，提交 `9a3f2d85`）：纯布局调整，不新增控件或配置项，不改变既有事件的语义。

当前缺口：

- 「通过筛选条件生成搜索条件」在主配置页与 OOBE 两个入口都没有埋点，无法衡量生成使用率、拦截率、成功率、耗时、生成结果规模（来源/关键词/组合条件数量）与规范化丢弃项数量；
- 搜索条件历史/收藏虽然复用 `filter_asset_*` 事件，但规格仍把 `kind` 限制为 `regex | prompt`，且没有针对 `kind=search` 的断言；
- 主配置页保存事件无法区分用户是否配置了非默认的搜索条件，无法观察手工搜索条件配置的使用情况；
- 主进程生成搜索条件的大模型调用尚未带 `purpose`，在 `llm_request_finished` 中会落到 `other`，无法与筛选 Prompt/正则/解读区分成本与失败率。

## What Changes

- 为搜索条件 AI 生成新增 4 个事件（复用 `filter-authoring` scene，通过 `surface` 区分入口）：
  - `filter_search_conditions_generate_requested`
  - `filter_search_conditions_generate_blocked`
  - `filter_search_conditions_generate_finished`
  - `filter_search_conditions_generate_failed`
- 事件只上报入口、时长、来源/关键词/组合条件计数、规范化错误计数、归类错误码与布尔标记，不上报筛选条件内容、搜索关键词、城市名、模型输出或原始错误文本。
- 扩展 `filter_asset_drawer_opened` / `filter_asset_used` / `filter_asset_favorited` / `filter_asset_deleted` 的 `kind` 枚举以包含 `search`（沿用现有事件与触发点，不新增历史/收藏事件）。
- 既有 `save_config_clicked` 与 `save_config_and_launch_clicked` 追加布尔参数 `has_custom_search_conditions`，不改变事件名与其它参数。
- 主进程 `filter-authoring:generate-search-conditions` 调用 `completes()` 时传 `purpose: 'search_conditions_generate'`，复用 `llm_request_finished` 统计调用结果与 token。
- 卡片重排不新增埋点；既有 tooltip/控件事件保持不变。
- 补充单测与 E2E 断言，并在 `openspec/changes/add-search-authoring-analytics/specs/analytics/spec.md` 记录 delta。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `analytics`: 修改「筛选条件创作埋点」的 `kind` 枚举并新增「搜索条件创作埋点」要求，覆盖主配置页与 OOBE 的搜索条件生成、搜索条件历史/收藏及保存配置时的自定义搜索条件标记。

## Impact

- `packages/ui/src/common/analyticsEvents.ts`
- `packages/utils/analytics/legacy-events.mjs`
- `packages/ui/src/main/features/filter-authoring/ipc.ts`
- `packages/ui/src/renderer/src/features/filter-authoring/explanation-error.ts`
- `packages/ui/src/renderer/src/features/filter-authoring/search-condition-analytics.ts`（新增）
- `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue`
- `packages/ui/src/renderer/src/page/Oobe/steps/StepSearch.vue`
- 单测与 E2E：`explanation-error.test.ts`、`search-condition-analytics.test.ts`、`Oobe/steps/analytics.test.ts`、`analyticsEvents.test.ts`、`FilterAssetDrawer.test.ts`、`FilterAssetList.test.ts`、`e2e/auto-chat-config.spec.ts`、`e2e/oobe-onboarding.spec.ts`、`e2e/analytics-events.spec.ts`
- 范围仅限已在 `feature/ui` 上的提交（`9a3f2d85`、`0a4d69c1`、`8bb18a79` 及对应 docs/archive 提交）；不考虑未合入 `feature/ui` 的分支或工作区改动。
