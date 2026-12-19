## 1. 生成器与数据层

- [x] 1.1 新增 `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs` 与 `.test.mjs`：筛选条件上下文、提示词、规范化（来源/关键词/城市/枚举 code/去重/错误列表）。
      —— 新增模块与 6 条单测；枚举清单取自 `job-filter-conditions-20241002.json` 与行业目录。
- [x] 1.2 守护进程筛选历史/收藏支持 `kind = search`（service、controller、测试）。
      —— `FILTER_ASSET_KINDS` 增加 `search`，序列化要求普通对象；补 canonical JSON 去重测试。
- [x] 1.3 客户端 SDK 类型扩展 `FilterAssetKind` 并补类型声明。
      —— `packages/client-sdk/index.d.mts`。
- [x] 1.4 主进程 `filter-authoring/ipc.ts` 新增 `filter-authoring:generate-search-conditions`，preload 与类型声明同步。
      —— 复用 `pickUsableLlmConfig` + `completes`，最多重试 2 次；preload 暴露 `window.api.filterAuthoring.generateSearchConditions`。

## 2. 搜索条件快照与抽屉

- [x] 2.1 新增 `JobSourceDragOrderer/search-conditions.ts` 与测试：pick/apply/compare/hasSearchConditions/摘要。
      —— 6 条单测覆盖表单/配置归一、默认判断、回填、生成应用与摘要。
- [x] 2.2 `filter-assets.ts` 增加 `saveSearchHistory` / `savePreviousSearchHistory`（失败只日志）。
      —— 实现为 `saveSearchHistory`（默认值过滤）与 `saveSearchHistorySnapshot`（不滤默认，供向导旧条件使用）。
- [x] 2.3 `FilterAssetDrawer.vue` / `FilterAssetList.vue` 支持 `search` 标题与摘要展示，补单测。
      —— 抽屉标题「历史记录 · 搜索条件」/「收藏 · 搜索条件」，列表摘要调用 `describeSearchConditionsSnapshot`。

## 3. 主配置页

- [x] 3.1 「搜索条件」卡片顶部右对齐工具区：`通过筛选条件生成搜索条件 | 历史记录 收藏`。
      —— 单独一行 `.search-conditions-toolbar`，竖线为「|」分割线元素。
- [x] 3.2 生成入口：缺模型走 `checkLlmConfigOrGuide` 弹窗引导；可用时调用 IPC、应用结果、写入历史与提示。
      —— 结果有被忽略项时提示警告；失败提示错误并保留表单。
- [x] 3.3 搜索历史/收藏抽屉入口与回填；保存配置时把有意义的搜索条件写入历史（`recordFilterHistory`）。
      —— 生成应用后立即写历史；`recordFilterHistory` 并行写入 Prompt/正则/搜索条件。

## 4. 配置向导

- [x] 4.1 Oobe state 增加旧搜索条件快照；`StepReview` 首次读取旧配置时保存。
      —— `state.previousSearchConditions`，仅首次写入，避免回退再前进被已覆盖配置刷新。
- [x] 4.2 `StepSearch` 列表视图新增「通过筛选条件生成搜索条件」按钮、禁用条件与 tooltip、调用共用 IPC 并应用结果。
      —— 未满足 `llmIntent === 'yes' && llmConfigured` 时禁用；应用后清空 `staticConditionsSourceCities` 防止城市自动覆盖。
- [x] 4.3 搜索条件步骤收尾（保存并完成 / 否）比较最终与旧快照，变化时保存旧搜索条件历史，失败不阻断。
      —— `savePreviousSearchHistoryIfChanged`，两条收尾路径都调用。
- [x] 4.4 补 OOBE model 单测。
      —— `buildOobeSearchConditionsSnapshot` 默认/回答是两种快照用例。

## 5. E2E 与验收

- [x] 5.1 `e2e/auto-chat-config.spec.ts` 补：工具栏入口与抽屉、缺模型弹窗引导、生成应用与保存历史、收藏回填。
      —— 新增 4 条「搜索条件：*」用例（含生成失败保持表单）。
- [x] 5.2 `e2e/oobe-onboarding.spec.ts` 补：按钮禁用、向导内生成应用、完成后旧搜索条件入历史。
      —— 新增 2 条「搜索条件：*」用例。
- [x] 5.3 devbox 上运行相关单测、`verify`、`build:unpack` 与目标 E2E 用例。
      —— 单测：web 59 例（含新增）、generator 6 例、daemon filter-library 7 例通过；`pnpm verify` 通过；
      electron-vite 构建 + electron-builder `--dir` 打包通过；主配置页目标 E2E 5 例、OOBE 目标 E2E 4 例
      （含既有搜索条件与首次启动向导用例）通过。`verify:typecheck-ratchet` 报 94（基线 93），
      新增/改动文件无类型错误，为 2026-12-06 基线后的既有漂移。
- [x] 5.4 `openspec validate search-conditions-authoring --strict`。
      —— 通过。
