## Why

自动开聊的「搜索条件」（职位来源列表与 BOSS 推荐筛选组合）目前只能手动配置：用户已经填好了城市、薪资、工作经验、职位类型等筛选条件，却还要自己再拆成搜索关键词和固定组合条件；配置历史与收藏也只覆盖 Prompt 与正则，搜索条件被整体覆盖后无法找回。本变更让大模型可以从现有筛选条件生成搜索条件，并为搜索条件补齐历史与收藏；配置向导里同样提供生成入口，并在覆盖前保留旧搜索条件。

## What Changes

- 主配置页「搜索条件」卡片顶部新增一行右对齐工具区：`通过筛选条件生成搜索条件 | 历史记录 收藏`（`|` 为分割线）。
  - 点击「通过筛选条件生成搜索条件」时先检查大模型配置；未配置或配置无效时弹窗提示并引导打开「配置大语言模型」窗口，不自动继续生成；配置可用时按当前筛选条件生成职位来源与固定组合条件并回填表单，同时写入搜索条件历史。
  - 「历史记录」「收藏」打开右侧抽屉（`历史记录 · 搜索条件` / `收藏 · 搜索条件`），展示搜索条件摘要，支持回填、收藏、删除；回填恢复 `jobSourceList`、遍历方式与组合条件。
- 筛选历史/收藏库新增 `search` 类型（与 `prompt` / `regex` 独立去重、分表存储）；主配置页保存配置时把有意义的搜索条件写入历史。
- 配置向导「搜索条件」步骤的职位来源列表视图新增「通过筛选条件生成搜索条件」按钮：按向导前面步骤设置的筛选条件生成搜索条件；未配置可用大模型时按钮禁用并说明原因。
- 配置向导完成时，若最终搜索条件与覆盖前的旧配置不同，把旧搜索条件写入历史（`kind = search`）；未变化不写入，写入失败不阻断完成。

## Capabilities

### New Capabilities

- `search-authoring`: 搜索条件的历史/收藏持久化与回填，以及基于筛选条件的大模型生成能力（主配置页入口、缺模型引导、结果规范化与回填）。

### Modified Capabilities

- `onboarding`: 搜索条件步骤增加「通过筛选条件生成搜索条件」按钮（含禁用条件）与覆盖前保存旧搜索条件历史的约束。

## Impact

- `packages/daemon/src/data/filter-library.service.ts`、`filter-library.controller.ts`（新增 `search` kind）
- `packages/client-sdk/index.mjs`、`index.d.mts`（类型扩展，端点不变）
- `packages/geek-auto-start-chat-with-boss/search-condition-generator.mjs`（新增生成器与规范化）
- `packages/ui/src/main/features/filter-authoring/ipc.ts`、`packages/ui/src/preload/index.ts` / `index.d.ts`（新增生成 IPC）
- `packages/ui/src/renderer/src/features/JobSourceDragOrderer/search-conditions.ts`（搜索条件快照/摘要/回填）
- `packages/ui/src/renderer/src/features/filter-authoring/*`（历史抽屉支持 `search`）
- `packages/ui/src/renderer/src/page/MainLayout/GeekAutoStartChatWithBoss/index.vue`
- `packages/ui/src/renderer/src/page/Oobe/{model.ts,steps/StepReview.vue,steps/StepSearch.vue}`
- 单测与 E2E：`e2e/auto-chat-config.spec.ts`、`e2e/oobe-onboarding.spec.ts`
