## ADDED Requirements

### Requirement: 流式补全

系统 SHALL 提供 `completesStream(config, messages, options, onDelta)` 作为流式补全封装。它 MUST 与 `completes` 共用同一套模型参数适配（普通模型采样参数、OpenAI/DeepSeek 推理预算、`reasoning_effort`、`_extra`），请求体 MUST 带 `stream: true`。每收到一个增量，SHALL 回调 `{ type: 'reasoning' | 'content', delta }`；全部结束后 SHALL 返回 `{ content, reasoning, finishReason }`，其中 `content`/`reasoning` 为拼接后的完整文本。

#### Scenario: 普通模型流式

- **WHEN** 以普通模型调用 `completesStream`
- **THEN** 请求 MUST 带 `stream: true` 且保持 `frequency_penalty` / `max_tokens` / `temperature`

#### Scenario: 推理模型流式

- **WHEN** 模型是 OpenAI o 系列/GPT-5 或 DeepSeek-R1/QwQ
- **THEN** 请求 MUST 使用与非流式相同的推理预算参数，MUST NOT 因流式而发送被服务商拒绝的采样参数

#### Scenario: 增量回调

- **WHEN** chunk 中出现 `delta.reasoning_content` / `delta.reasoning` 或 `delta.content`
- **THEN** MUST 分别以 `reasoning` / `content` 类型回调对应增量
- **AND** 最终返回的拼接文本 MUST 与回调增量一致

#### Scenario: finish_reason 透传

- **WHEN** 流中某个 chunk 带有 `finish_reason`
- **THEN** 返回值 MUST 带该值，供调用方区分输出截断与正常结束
