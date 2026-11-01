## Context

所有 AI 功能都经 `completes()` 拿到 `choices[0].message.content`。推理模型的思考过程在 `reasoning_content`，最终回答仍在 `content`；因此结构化结果不需要解析思考内容，但 `content` 的包装方式更自由：可能带“以下是结果”之类的前后说明、多个 ```json 围栏，或先给一个示例再给最终 JSON。

当前解析分三处：

- `llm-job-filter.mjs`：围栏 + 首尾花括号。
- `filter-rule-generator.mjs`：同样思路，错误码不同。
- `boss-operation.ts`（已读不回）：只剥围栏，最脆弱。

## Goals / Non-Goals

- Goals：让所有 JSON 需求在推理模型下稳定解析；失败时仍走既有重试/报错；提醒入口保留推理配置。
- Non-Goals：不解析或展示 `reasoning_content`；不引入宽松 JSON（尾逗号、单引号）解析；不改变各功能的业务语义。

## Decisions

### D1 · 共享解析器，按“围栏 → 花括号配对”查找

`parseLlmJson` 先收集所有 ```json / ``` 围栏内容，再追加全文作为候选；对每个候选从每个 `{` 开始做括号配对（跳过字符串内的括号与转义），找到第一个 `JSON.parse` 成功的完整对象。这样：

- 前面有解释、后面有总结不影响；
- 第一个围栏是示例、第二个才是结果时也能取到；
- 字符串值里出现 `{` / `}` 不会被误判。

找不到可解析对象时抛错；各调用方保留自己的错误码（`RULE_RESPONSE_NOT_JSON` 等）。

### D2 · 只解析 `content`，不碰 `reasoning_content`

推理模型的思考过程可能包含多个草稿 JSON，解析它会把中间态当成结果。统一只读 `message.content`；`reasoning_content` 仅用于模型自己的推理，不进入业务逻辑。

### D3 · 提醒入口透传完整配置并提高 DeepSeek 默认预算

`boss-operation.ts` 原来手工拼 `{baseURL, apiKey, model}`，会丢掉 `reasoningEffort`/`_extra`。改为直接传 `llmConfig`。同时在 `completes()` 里给 DeepSeek/QwQ 的 `max_tokens` 设 512 下限：JSON 包装与一句话回复通常不超过它，但 100 容易在闭合括号前被截断；OpenAI 推理仍用 4096 的 `max_completion_tokens` 下限。

## Risks / Trade-offs

- 从每个 `{` 开始扫描在极端长文本下是 O(n²)，但模型输出有 token 上限，实际可忽略。
- 若模型输出两个合法对象，取第一个；提示词已要求只输出一个结果，且失败重试仍保留。
- 不修复尾逗号/单引号等非法 JSON：放宽会掩盖模型问题，宁可重试或报错。
