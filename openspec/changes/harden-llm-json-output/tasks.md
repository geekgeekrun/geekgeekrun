## 1. 共享解析与调用方

- [ ] 1.1 新增 `llm-json.mjs` 的 `parseLlmJson`（围栏 → 花括号配对），并补单测：前后说明、多个围栏、字符串内花括号、无 JSON
- [ ] 1.2 `llm-job-filter.mjs` 改为复用该解析器并保留导出；`filter-rule-generator.mjs` 复用它并保留 `EMPTY_RULE_RESPONSE` / `RULE_RESPONSE_NOT_JSON` 错误码
- [ ] 1.3 「已读不回自动复聊」改用 `parseLlmJson`，并把完整 `llmConfig` 传给 `completes()`，保留 `reasoningEffort` / `_extra`
- [ ] 1.4 `completes()` 给 DeepSeek/QwQ 推理模型 `max_tokens` 设 512 下限；更新 `.d.mts` 配置类型

## 2. 验收

- [ ] 2.1 相关单测与全量单测通过；覆盖率、`pnpm verify`、类型棘轮不超基线
- [ ] 2.2 `build:unpack` 后跑提醒配置与配置页 E2E
- [ ] 2.3 `openspec validate harden-llm-json-output --strict` 通过
