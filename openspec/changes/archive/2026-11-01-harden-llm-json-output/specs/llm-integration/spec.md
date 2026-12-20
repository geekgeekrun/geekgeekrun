## MODIFIED Requirements

### Requirement: LLM 请求封装

系统 SHALL 通过 `packages/utils/gpt-request.mjs` 的 `completes({ baseURL, apiKey, model }, messages)` 作为整个 LLM 集成对外的唯一出口。该封装 MUST 使用官方 `openai` SDK（当前 6.x，兼容 Node 20）：用 `baseURL`、`apiKey` 构造 `new OpenAI(...)` 客户端，把 `model` 与调用方传入的 `messages` 一起交给 `openai.chat.completions.create()`，并返回完整的 `completion` 对象（含 `usage`）。模型名、接口地址、密钥与思考强度一律来自配置、不写死。

对非推理模型，请求 MUST 保持既有采样参数：`frequency_penalty: 0`、`max_tokens`（默认 100）、`temperature`（默认 0.1）；调用方可显式覆盖 `maxTokens` / `temperature`。对推理模型，封装 MUST 自动适配，避免发送服务商会拒绝的参数：

- OpenAI o 系列 / GPT-5：使用 `max_completion_tokens`（不小于 4096），MUST NOT 发送 `temperature` / `frequency_penalty`；
- DeepSeek-R1 / `deepseek-reasoner` / QwQ：使用 `max_tokens`，默认预算不小于 512，MUST NOT 发送 `temperature` / `frequency_penalty`；
- 配置了 `reasoningEffort` 时 MUST 以 `reasoning_effort` 发送，并按 OpenAI 推理模型规则处理输出预算；
- `_extra` 中的字段 MUST 合并进请求体，供服务商特有参数（如 `enable_thinking`）使用。

#### Scenario: 以模型三元组与消息发起补全

- **WHEN** 调用方以 `{ baseURL, apiKey, model }` 与 `messages` 调用 `completes()`
- **THEN** 系统用 `baseURL` 与 `apiKey` 新建一个 `OpenAI` 客户端（每次调用都新建、无复用/连接池）
- **THEN** 系统以注入的 `messages`、`model` 调用 `chat.completions.create()`
- **THEN** 系统把 `completion.choices[0].message.content` 打印到 stdout，并原样返回完整 `completion` 对象

#### Scenario: 采样参数不可配置

- **WHEN** 模型不是推理模型且调用方未显式传入采样参数
- **THEN** 请求 MUST 携带 `frequency_penalty: 0`、`max_tokens: 100`、`temperature: 0.1`
- **AND** 这些默认值 MUST NOT 通过配置页暴露；配置页只提供模型、地址、密钥与深度思考强度

#### Scenario: OpenAI 推理模型自动适配

- **WHEN** 模型名为 `o3-mini`、`gpt-5` 等 OpenAI 推理模型
- **THEN** 请求 MUST 使用 `max_completion_tokens`（不小于 4096）
- **AND** MUST NOT 携带 `temperature`、`frequency_penalty` 或 `max_tokens`

#### Scenario: DeepSeek 推理模型自动适配

- **WHEN** 模型名为 `deepseek-reasoner`、`deepseek-r1` 或 `qwq` 推理模型
- **THEN** 请求 MUST 使用 `max_tokens`（未显式指定时不小于 512），并 MUST NOT 携带 `temperature`、`frequency_penalty`

#### Scenario: 配置深度思考强度

- **WHEN** `llm.json` 的模型条目设置了 `reasoningEffort: "high"`
- **THEN** 请求 MUST 携带 `reasoning_effort: "high"`，并使用 `max_completion_tokens`

#### Scenario: 合并服务商扩展参数

- **WHEN** 模型条目的 `_extra` 为 `{ "enable_thinking": true }`
- **THEN** 请求体 MUST 合并该字段；同名键以 `_extra` 为准

## ADDED Requirements

### Requirement: AI 结构化输出的 JSON 解析

所有需要模型返回 JSON 的功能（AI 职位筛选、Prompt→正则、已读不回自动复聊的 `response` 等）SHALL 使用同一个健壮解析器 `llm-json.mjs` 的 `parseLlmJson`。解析器 MUST 先尝试所有 ```json / ``` 代码围栏，再在全文里按花括号配对查找第一个可被 `JSON.parse` 解析的完整对象；MUST 兼容 JSON 前后的说明文字、多个围栏，以及字符串值里的花括号。找不到可解析对象时 MUST 抛错，由调用方按既有重试/失败语义处理，MUST NOT 静默降级为“全部匹配”或伪造结果。

解析器 MUST 只读取 `choices[0].message.content`（最终回答），MUST NOT 把 `reasoning_content`（推理过程）当作结构化结果。

#### Scenario: 前后说明与围栏

- **WHEN** 模型返回 `解释\n```json\n{"match":true}\n```\n完`
- **THEN** 解析器 SHALL 返回 `{ "match": true }`

#### Scenario: 多个围栏

- **WHEN** 模型先返回一个不可解析的示例围栏，再返回最终 JSON 围栏
- **THEN** 解析器 SHALL 跳过示例并返回最终 JSON

#### Scenario: 字符串里的花括号

- **WHEN** JSON 字符串值中包含 `{` / `}`
- **THEN** 解析器 MUST 正确配对，不得提前截断

#### Scenario: 非字符串或没有 JSON

- **WHEN** 模型返回空内容、非字符串或没有可解析对象
- **THEN** 解析器 MUST 抛错；调用方 MUST 按既有重试或失败提示处理

#### Scenario: 只解析最终回答

- **WHEN** 推理模型同时返回 `reasoning_content` 与 `content`
- **THEN** 解析器 MUST 只解析 `content`，MUST NOT 使用 `reasoning_content`
