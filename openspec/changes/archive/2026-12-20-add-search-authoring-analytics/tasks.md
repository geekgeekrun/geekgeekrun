## 1. 规范与注册表

- [x] 1.1 在 `packages/ui/src/common/analyticsEvents.ts` 新增 `SEARCH_AUTHORING_ANALYTICS_EVENTS` 常量组（4 个事件）
- [x] 1.2 在 `packages/utils/analytics/legacy-events.mjs` 登记 4 个新事件名，保持排序
- [x] 1.3 修正 `analyticsEvents.test.ts` 对已归档 `add-feature-analytics` 规格的路径，并补充新常量组校验

## 2. 埋点实现

- [x] 2.1 在 `explanation-error.ts` 增加 `classifySearchConditionsGenerateError`，覆盖配置缺失、空响应、非法响应、模型错误与 unknown
- [x] 2.2 新增 `search-condition-analytics.ts`，提供搜索条件生成结果摘要（启用来源数、关键词数、固定组合条件数、错误数、是否有推理）
- [x] 2.3 主配置页 `handleGenerateSearchConditions` 上报 requested / blocked / finished / failed（`surface: 'config'`），并正确区分拦截原因与耗时
- [x] 2.4 OOBE `StepSearch.generateSearchConditions` 上报 requested / finished / failed（`surface: 'oobe_search'`）
- [x] 2.5 主配置页 `save_config_clicked` 与 `save_config_and_launch_clicked` 追加 `has_custom_search_conditions`
- [x] 2.6 `filter-authoring:generate-search-conditions` 的 `completes()` 调用增加 `purpose: 'search_conditions_generate'`
- [x] 2.7 确认搜索条件历史/收藏复用 `filter_asset_*` 且 `kind='search'` 规格同步更新

## 3. 测试

- [x] 3.1 单测：`explanation-error.test.ts` 与新 `search-condition-analytics.test.ts`
- [x] 3.2 单测：`Oobe/steps/analytics.test.ts` 补充 StepSearch 生成成功/失败事件
- [x] 3.3 单测：`FilterAssetDrawer.test.ts` / `FilterAssetList.test.ts` 断言 `kind='search'` 的事件参数
- [x] 3.4 E2E：`auto-chat-config.spec.ts` 的搜索条件用例断言 requested/blocked/finished/failed、历史/收藏 `kind=search` 与保存的 `has_custom_search_conditions`
- [x] 3.5 E2E：`oobe-onboarding.spec.ts` 的向导生成搜索条件用例断言 `surface='oobe_search'` 事件
- [x] 3.6 校验：`openspec validate add-search-authoring-analytics --strict`、`pnpm test:unit`、相关 E2E 用例

## 4. 验收与说明

- [x] 4.1 复跑 `pnpm verify:modules` / `pnpm verify:worker-clean` 并确认无敏感参数泄漏
- [x] 4.2 将实现结果与偏离说明回写本变更（如有）
