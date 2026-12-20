## Why

接入推理模型后，最终回答仍由 `choices[0].message.content` 返回，但模型可能在 JSON 前后附带解释、使用多个 ```json 围栏，或先给示例再给结果。当前有两类风险：

- 「已读不回自动复聊」的解析只执行 `replace(/^```json/m,'')` / `replace(/```$/m,'')` 后直接 `JSON.parse`；出现前后说明或多个围栏时必然失败。
- 该入口调用 `completes()` 时只传了 `baseURL/apiKey/model`，把 `llm.json` 里的 `reasoningEffort` 与 `_extra` 丢掉了；DeepSeek-R1 的默认 `max_tokens: 100` 也可能在 JSON 说完之前被截断。

其余功能（AI 职位筛选、Prompt→正则）已有“围栏 + 取首尾花括号”的解析，但实现分散，值得统一成一套健壮解析。

## What Changes

- 新增 `llm-json.mjs` 的 `parseLlmJson`：先尝试所有 ```json 围栏，再在全文里按花括号配对查找第一个可被 `JSON.parse` 解析的完整对象；兼容前后说明、多个围栏、字符串里的花括号。
- `llm-job-filter.mjs` 与 `filter-rule-generator.mjs` 统一使用该解析器（保留各自的错误码）。
- 「已读不回自动复聊」改用 `parseLlmJson`，并把完整的 `llmConfig` 传给 `completes()`，保留 `reasoningEffort` 与 `_extra`。
- 推理模型的默认输出预算：OpenAI 仍至少 4096 `max_completion_tokens`；DeepSeek-R1/QwQ 的 `max_tokens` 默认至少 512，避免 JSON 被截断。
- 补充解析器、生成器与 `completes()` 单测。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `llm-integration`: 统一 AI 结构化输出的 JSON 解析；DeepSeek 推理模型的默认输出预算下限；提醒入口保留推理配置。

## Impact

- `packages/geek-auto-start-chat-with-boss/llm-json.mjs`（新增）、`llm-job-filter.mjs`、`filter-rule-generator.mjs`。
- `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts`：解析与配置透传。
- `packages/utils/gpt-request.mjs` / `.d.mts`：DeepSeek 推理默认预算与配置字段类型。
- 单测：`llm-json.test.mjs`、`llm-job-filter.test.mjs`、`filter-rule-generator.test.mjs`、`gpt-request.test.mjs`。
