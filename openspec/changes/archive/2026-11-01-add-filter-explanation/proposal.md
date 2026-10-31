## Why

配置页的筛选条件由城市、薪资、经验、公司白名单/黑名单、三个正则、匹配逻辑与活跃度组成，字段多、正则语义容易写反。用户填完后很难判断“这套条件实际会匹配什么、排除什么”，只能靠职位匹配测试逐条试。需要一个只读的「解释器」：把当前表单条件和程序的匹配口径交给大模型，用自然语言分章节说明，并给出会匹配/不会匹配的示例。

## What Changes

- 在「字符串/正则匹配」工具栏、「使用大模型生成筛选条件」旁边新增按钮「使用大模型解读筛选条件」。
- 点击后弹出「筛选条件解读」窗口，自动请求模型并展示：
  - 当前条件总览；
  - 逐字段含义；
  - 可能匹配的职位示例；
  - 可能不匹配的职位示例及原因；
  - 边界与注意事项。
- 请求内容包含当前筛选条件的 JSON（字段白名单，不含任何凭据）、字段含义与本程序正则模式的匹配过程。
- 只读：解读 MUST NOT 修改表单、写配置、写历史或触发任务。
- 复用现有 `llm.json` 配置；未配置模型时引导配置，失败时展示错误并允许重试。
- 输出按纯文本展示（不执行 HTML/Markdown），示例职位明确标注为模型构造的说明性例子。

## Capabilities

### New Capabilities

无（扩展已有 `filter-authoring` 能力）。

### Modified Capabilities

- `filter-authoring`: 新增「使用大模型解读当前筛选条件」要求。

## Impact

- 新增 `filter-explainer.mjs`：字段白名单、字段含义、匹配过程与消息构造。
- `filter-authoring` IPC 新增 `explain-filters`；preload 暴露 `explainFilters`。
- 新增 `FilterExplanationDialog.vue`；`PromptAuthoringPanel.vue` 增加入口按钮。
- 单测覆盖字段白名单/消息构造/弹窗状态；E2E 覆盖按钮、弹窗、请求载荷不含凭据。
