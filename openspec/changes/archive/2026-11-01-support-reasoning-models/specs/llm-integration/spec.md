## MODIFIED Requirements

### Requirement: LLM 请求封装

系统 SHALL 通过 `packages/utils/gpt-request.mjs` 的 `completes({ baseURL, apiKey, model }, messages)` 作为整个 LLM 集成对外的唯一出口。该封装 MUST 使用官方 `openai` SDK（当前 6.x，兼容 Node 20）：用 `baseURL`、`apiKey` 构造 `new OpenAI(...)` 客户端，把 `model` 与调用方传入的 `messages` 一起交给 `openai.chat.completions.create()`，并返回完整的 `completion` 对象（含 `usage`）。模型名、接口地址、密钥与思考强度一律来自配置、不写死。

对非推理模型，请求 MUST 保持既有采样参数：`frequency_penalty: 0`、`max_tokens`（默认 100）、`temperature`（默认 0.1）；调用方可显式覆盖 `maxTokens` / `temperature`。对推理模型，封装 MUST 自动适配，避免发送服务商会拒绝的参数：

- OpenAI o 系列 / GPT-5：使用 `max_completion_tokens`（不小于 4096），MUST NOT 发送 `temperature` / `frequency_penalty`；
- DeepSeek-R1 / `deepseek-reasoner` / QwQ：使用 `max_tokens`，MUST NOT 发送 `temperature` / `frequency_penalty`；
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
- **THEN** 请求 MUST 使用 `max_tokens`，并 MUST NOT 携带 `temperature`、`frequency_penalty`

#### Scenario: 配置深度思考强度

- **WHEN** `llm.json` 的模型条目设置了 `reasoningEffort: "high"`
- **THEN** 请求 MUST 携带 `reasoning_effort: "high"`，并使用 `max_completion_tokens`

#### Scenario: 合并服务商扩展参数

- **WHEN** 模型条目的 `_extra` 为 `{ "enable_thinking": true }`
- **THEN** 请求体 MUST 合并该字段；同名键以 `_extra` 为准

### Requirement: llm.json 配置字段

系统 SHALL 以 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 作为配置模板，模板 MUST 是仅含单个元素的数组，每个元素 MUST 支持字段 `providerCompleteApiUrl`（OpenAI 兼容 `baseURL`，须以 `http(s)://` 开头，默认 `""`）、`providerApiSecret`（作 `apiKey`，默认 `""`）、`model`（模型名，默认 `""`）、`reasoningEffort`（深度思考强度，`""` / `low` / `medium` / `high`，默认 `""`）、`enabled`（是否参与候选池，默认 `true`）、`serveWeight`（加权随机权重，默认 `100`，运行时夹逼到 `[1,100]`）与 `_extra`（合并进请求体的扩展对象，默认 `{}`）。模板 MUST 不含 `id` 字段；`id` 仅在经 UI 保存时由 `uuid()` 现生成，而回退逻辑以 `id` 为键。

#### Scenario: 首次运行复制模板

- **WHEN** 用户首次运行、用户目录尚无 `llm.json`
- **THEN** 系统把单元素数组模板复制到用户配置目录，元素各字段取上述默认值（`reasoningEffort` 为空串、`_extra` 为空对象）

#### Scenario: 手工直编的单模型缺少 id

- **WHEN** 用户手工直编、从未经 UI 保存的单模型配置里 `id` 为 `undefined`
- **THEN** 首轮 `blockModelSet.has(undefined)` 为假仍可用，一旦失败 `blockModelSet.add(undefined)` 即将其拉黑，循环随即以 `CANNOT_FIND_A_USABLE_MODEL` 终止

#### Scenario: 深度思考强度保存与回显

- **WHEN** 用户在 LLM 配置窗口选择「深度思考强度」并保存
- **THEN** `llm.json` 对应条目 MUST 写入 `reasoningEffort`，再次打开窗口 MUST 回显该选择
- **AND** 手工写入的 `_extra` MUST 在 UI 保存后保留
