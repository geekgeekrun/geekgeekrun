## Why

解读输出预算目前写死在代码里（4096 首次、空回答 8192 重试），用户无法按自己的模型调整。不同服务商的输出上限和推理模型的实际需要差异很大：默认 4096 对大多数解读够用，DeepSeek 官方推理模型给 8192 更稳。

## What Changes

- `llm.json` 每个模型新增 `explanationMaxTokens`（解读最大输出 token，正整数，默认 **4096**）。
- 「配置大语言模型」窗口新增「解读最大输出 token」数字输入；默认 4096，填写后保存/回显。
- DeepSeek 官网预设（`api.deepseek.com` 的 DeepSeek-R1 / DeepSeek-V3）把该值设为 **8192**；其他预设保持 4096。
- 「筛选条件解读」改为**单次请求**：使用该模型的 `explanationMaxTokens`，不再做 4096→8192 自动重试。
- 空回答错误提示改为引导用户「调大解读最大输出 token」或换用非推理模型。
- 补充配置页单测与 LLM 配置窗口 E2E（默认值、保存回显、DeepSeek 预设 8192）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `filter-authoring`: 解读输出预算由模型配置决定，取消自动重试。
- `llm-integration`: `llm.json` 新增 `explanationMaxTokens` 字段及默认值。

## Impact

- `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json`
- `packages/ui/src/renderer/src/page/LlmConfig/index.vue` 与其单测
- `packages/ui/src/main/features/filter-authoring/ipc.ts`、`FilterExplanationDialog.vue`
- `e2e/llm-config-save.spec.ts`
