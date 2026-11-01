## Why

“不合适时怎么处理”目前只能在配置页事后逐项设置：向导只收集筛选条件、生成的正则预览也只显示正则字段，用户生成完还要回到配置页重新配置。希望把这一步收进生成流程：在向导里选择与配置页相同的策略，预览时能看到处理方式与标注范围，应用后直接回填。

## What Changes

- 新增共享模块 `not-suit-strategy-options.mjs`：统一“不合适处理方式 / 标注范围”的选项、默认值、合法值校验与从表单提取；配置页的 `NotSuitStrategyCard`、Prompt 向导、Prompt→正则预览共用同一份，保证“选项与这里相同”。
- Prompt 生成向导新增「不合适处理」步骤：
  - 有筛选条件时展示；用户一个条件都没填时跳过该步，直接进入「查看生成结果」；
  - 初值取当前表单的处理配置；
  - 按已填条件展示工作地/薪资/工作经验的策略与标注范围，职位名称/类型/描述展示通用策略，活跃度仅在启用时展示；
  - 完成时随结构化条件返回，不直接写配置。
- Prompt 草稿按条件分类写明“不符合时”的处理方式（工作地/薪资/经验/公司正则/职位/活跃度），让 AI 匹配知道是否应标记；跳过类策略明确“只跳过、不标记”。
- 生成的正则/字符串预览新增「不合适时怎么处理」「不合适标注范围」两列，并按字段类别映射；应用时把本次处理配置一并写入表单。
- 手动输入 Prompt 生成时使用当前表单的处理配置（预览与应用均保持原值）。
- 正则/字符串历史与收藏快照包含这些策略字段，回填时恢复。
- 更新单测与配置页 E2E。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 向导新增不合适处理步骤；规则预览新增两列并回填策略配置。

## Impact

- 新增 `packages/geek-auto-start-chat-with-boss/not-suit-strategy-options.mjs`
- `filter-prompt-builder.mjs` / 测试
- `filter-rule-generator.mjs`（仅标签/预览辅助，策略由配置覆盖，不让模型生成）
- `packages/ui/src/renderer/src/features/filter-authoring/`：`PromptWizardDialog.vue`、`PromptAuthoringPanel.vue`、`filter-rule-preview.ts`、`filter-assets.ts`、`NotSuitStrategyCard.vue` 及测试
- `e2e/auto-chat-config.spec.ts`
- 同步修订未归档的 `add-prompt-and-filter-tooling` 中“向导暂不提供不合适处理”的要求
