## 1. 生成器与数据层

- [ ] 1.1 新增 `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs` 与 `.test.mjs`：筛选条件上下文、提示词、规范化（来源/关键词/城市/枚举 code/去重/错误列表）。
- [ ] 1.2 守护进程筛选历史/收藏支持 `kind = search`（service、controller、测试）。
- [ ] 1.3 客户端 SDK 类型扩展 `FilterAssetKind` 并补类型声明。
- [ ] 1.4 主进程 `filter-authoring/ipc.ts` 新增 `filter-authoring:generate-search-conditions`，preload 与类型声明同步。

## 2. 搜索条件快照与抽屉

- [ ] 2.1 新增 `JobSourceDragOrderer/search-conditions.ts` 与测试：pick/apply/compare/hasSearchConditions/摘要。
- [ ] 2.2 `filter-assets.ts` 增加 `saveSearchHistory` / `savePreviousSearchHistory`（失败只日志）。
- [ ] 2.3 `FilterAssetDrawer.vue` / `FilterAssetList.vue` 支持 `search` 标题与摘要展示，补单测。

## 3. 主配置页

- [ ] 3.1 「搜索条件」卡片顶部右对齐工具区：`通过筛选条件生成搜索条件 | 历史记录 收藏`。
- [ ] 3.2 生成入口：缺模型走 `checkLlmConfigOrGuide` 弹窗引导；可用时调用 IPC、应用结果、写入历史与提示。
- [ ] 3.3 搜索历史/收藏抽屉入口与回填；保存配置时把有意义的搜索条件写入历史（`recordFilterHistory`）。

## 4. 配置向导

- [ ] 4.1 Oobe state 增加旧搜索条件快照；`StepReview` 首次读取旧配置时保存。
- [ ] 4.2 `StepSearch` 列表视图新增「通过筛选条件生成搜索条件」按钮、禁用条件与 tooltip、调用共用 IPC 并应用结果。
- [ ] 4.3 搜索条件步骤收尾（保存并完成 / 否）比较最终与旧快照，变化时保存旧搜索条件历史，失败不阻断。
- [ ] 4.4 补 OOBE model 单测。

## 5. E2E 与验收

- [ ] 5.1 `e2e/auto-chat-config.spec.ts` 补：工具栏入口与抽屉、缺模型弹窗引导、生成应用与保存历史、收藏回填。
- [ ] 5.2 `e2e/oobe-onboarding.spec.ts` 补：按钮禁用、向导内生成应用、完成后旧搜索条件入历史。
- [ ] 5.3 devbox 上运行相关单测、`verify`、`build:unpack` 与目标 E2E 用例。
- [ ] 5.4 `openspec validate search-conditions-authoring --strict`。
