## Context

所有 LLM 调用都经过 `packages/utils/gpt-request.mjs` 的 `completes()`。它现在固定发送：

```js
{ messages, model, frequency_penalty: 0, max_tokens: maxTokens, temperature }
```

`llm.json` 的模型条目只有 Base URL、密钥、模型名、启用、权重与预留的 `_extra`。配置页还明确告知用户「暂不支持推理模型」。

OpenAI Node SDK 4.91.1 的类型里已有 `reasoning_effort` / `max_completion_tokens`，但请求没有使用；7.47.0（当前最新）要求 Node ≥22，而项目 Volta 锁定 Node 20.16.0。6.49.0 是 6.x 最新，无 Node 引擎限制，并支持 `reasoning_effort` 的 `minimal/low/medium/high/xhigh/max`。

## Goals / Non-Goals

- Goals：让 DeepSeek-R1、OpenAI o 系列 / GPT-5 等推理模型开箱可用；普通模型行为不变；配置页能设置思考强度并保留服务商扩展参数。
- Non-Goals：不升级 Node 运行时；不实现流式输出、思考过程展示或 `reasoning_content` 的额外渲染；不改变多模型加权/回退链路。

## Decisions

### D1 · 升级到 openai 6.49.0，不换 SDK

官方 `openai` SDK 6.x 支持 `reasoning_effort`、`max_completion_tokens`，且不限制 Node 20；7.x 要求 Node ≥22。继续用官方 SDK，避免换第三方 SDK 带来的兼容面。`chat.completions.create()` 仍是现有调用方式，不需要改调用方。

### D2 · 自动识别两类推理模型，分别适配参数

- OpenAI 推理（模型名匹配 `o1/o3/o4/gpt-5`，允许 `openai/o3-mini`、`o3-mini` 等写法）：用 `max_completion_tokens`，输出预算至少 4096（思考 token 也占预算），省略 `temperature` 与 `frequency_penalty`。
- DeepSeek / QwQ 推理（`deepseek-r1`、`deepseek-reasoner`、`qwq`）：这些服务商用 `max_tokens` 限制最终回答，继续用 `max_tokens`，省略 `temperature` 与 `frequency_penalty`。
- 普通模型：完全保持 `frequency_penalty: 0` + `max_tokens` + `temperature`。
- 配置了 `reasoningEffort` 的模型按 OpenAI 推理规则处理（`max_completion_tokens` + `reasoning_effort`），用于自定义/代理服务商。

### D3 · `reasoningEffort` 与 `_extra`

`llm.json` 每个模型新增可选 `reasoningEffort`（空串 / `low` / `medium` / `high`）。空串不发送；非空发送 `reasoning_effort`。`_extra` 对象在标准参数之后合并进请求体，后写的键可以覆盖标准参数，用于 Qwen `enable_thinking`、OpenRouter `reasoning` 等服务商特有字段。

配置页新增「深度思考强度」下拉，不做模型名白名单限制；用户选错模型时由服务商报错，配置页只描述用途。`onMounted` 的已知字段映射加入 `reasoningEffort` 与 `_extra`，保存时原样带回，避免手工配置被 UI 抹掉。

### D4 · 默认预算只对 OpenAI 推理模型抬高

普通模型默认 `max_tokens: 100` 不变，避免影响已读不回等短回复调用。OpenAI 推理模型把下限抬到 4096：思考 token 计入 `max_completion_tokens`，100 很可能只够思考、没有可见回答。DeepSeek 的 `max_tokens` 只约束最终回答，保持调用方传入值。

## Risks / Trade-offs

- 模型名识别是启发式：自定义代理可能把 o3 改名，用户可显式设置 `reasoningEffort` 或依赖 `_extra`。识别不中时按普通模型处理，服务商仍可能报错；配置页文案说明「仅推理模型需要设置」。
- 抬到 4096 会增加最坏情况下的输出上限，但不会强制消耗；实际费用仍由模型返回的 token 数决定。
- `_extra` 允许覆盖标准参数，属于高级逃生口；配置页不提供可视化编辑，只在 llm.json 中维护，避免把任意请求体暴露成普通表单项。
- 升级 SDK 跨了两个大版本：`chat.completions.create` 与默认导出保持兼容，现有 mock 单测与 E2E 会验证运行时导入；若发现其他 API 差异再单独处理。
