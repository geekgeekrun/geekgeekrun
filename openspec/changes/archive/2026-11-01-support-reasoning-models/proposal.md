## Why

配置页明确写着「暂不支持推理模型（例如 DeepSeek-R1）」，但用户已经可以使用 DeepSeek-R1、OpenAI o 系列等深度思考模型。当前 `completes()` 对每个模型都硬编码发送 `temperature`、`frequency_penalty` 和 `max_tokens`：

- OpenAI o 系列 / GPT-5 会拒绝 `temperature`（只接受默认值）和 `frequency_penalty`，并要求用 `max_completion_tokens`；直接把模型名改成 `o3-mini` 会 400。
- 推理模型的思考 token 也占输出预算，沿用普通模型的 100 token 上限容易得到空回复。
- 当前 `openai` SDK 4.91.1 虽然类型上支持 `reasoning_effort`，但没有在请求里使用；需要升级并显式接入。

## What Changes

- 把 `openai` 从 `4.91.1` 升级到 `6.49.0`（7.x 要求 Node ≥22，本项目 Volta 锁 20.16，因此取 6.x 最新）。
- `completes()` 自动识别推理模型并适配请求参数：
  - OpenAI o 系列 / GPT-5：`max_completion_tokens`（不小于 4096），省略 `temperature` / `frequency_penalty`；
  - DeepSeek-R1 / `deepseek-reasoner` / QwQ：继续用 `max_tokens`，省略 `temperature` / `frequency_penalty`；
  - 普通模型保持原参数不变。
- `llm.json` 每个模型新增可选 `reasoningEffort`（`low` / `medium` / `high`，空串表示不设置），配置后以 `reasoning_effort` 发送；`_extra` 对象合并进请求体，支持服务商特有参数（如 Qwen 的 `enable_thinking`）。
- 配置页删除「暂不支持推理模型」提示，新增「深度思考强度」下拉；新增 DeepSeek-R1 配置模板；保存/回显保留 `reasoningEffort` 与 `_extra`。
- 补充 `completes()`、配置页单测与 LLM 配置窗口 E2E。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `llm-integration`: LLM 请求封装支持推理模型的参数适配与思考强度配置；`llm.json` 新增 `reasoningEffort` 并明确 `_extra` 的合并语义。

## Impact

- `packages/utils/package.json` / `pnpm-lock.yaml`：openai 4.91.1 → 6.49.0。
- `packages/utils/gpt-request.mjs` / `.d.mts`：推理模型识别、参数适配、`reasoning_effort`、`_extra`。
- `packages/ui/src/renderer/src/page/LlmConfig/index.vue`：提示文案、深度思考强度下拉、DeepSeek-R1 模板、`_extra` 保留。
- `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json`：新增 `reasoningEffort`。
- 单测 `gpt-request.test.mjs`、`LlmConfig/index.test.ts`，E2E `llm-config-save.spec.ts`。
