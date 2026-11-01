## Why

接入推理模型后，服务商会在 `message.reasoning_content`（DeepSeek/Qwen）或 `message.reasoning`（OpenRouter）返回思考过程，但当前两个 AI 结果界面都只展示最终结果：

- 「生成的正则/字符串预览」看不到模型为什么这样生成，难以判断是否要应用；
- 「筛选条件解读」看不到模型的推理脉络。

## What Changes

- `gpt-request.mjs` 新增 `extractReasoningContent(completion)`：依次读取 `reasoning_content`、`reasoning`、`reasoning_details[].text`，返回去空白后的纯文本；没有则返回空串。只读推理过程，不用它替代最终回答。
- `filter-authoring:generate-rules` 与 `filter-authoring:explain-filters` 的返回值新增 `reasoning` 字段，preload 类型同步。
- 「生成的正则/字符串预览」底部左侧新增「查看深度思考」信息提示：有推理内容时悬停显示，限制高度可滚动；没有时不显示。
- 「筛选条件解读」顶部用类似 Markdown 引用的灰色块展示推理内容（左侧灰边、浅底、可滚动），有内容才显示。
- 两处都按纯文本渲染，不使用 `v-html`；不写入配置、历史或数据库。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 新增「展示模型深度思考」要求，覆盖规则预览与解读弹窗。
- `llm-integration`: 新增「推理过程的提取」要求，明确兼容的字段与空值语义。

## Impact

- `packages/utils/gpt-request.mjs` / `.d.mts`：`extractReasoningContent`。
- `packages/ui/src/main/features/filter-authoring/ipc.ts`、preload 类型。
- `packages/ui/src/renderer/src/features/filter-authoring/PromptAuthoringPanel.vue`（tooltip）、`FilterExplanationDialog.vue`（引用块）。
- 单测与 `e2e/auto-chat-config.spec.ts`。
