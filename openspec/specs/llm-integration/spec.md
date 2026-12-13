# llm-integration Specification

## Purpose
大模型接入的统一出口：`completes()` 封装请求与推理模型参数适配，按权重在多模型间
选择并在失败时回退，记录用量日志；同时定义 `llm.json` 的字段、配置/模拟窗口，以及
调用方需要的结构化 JSON 解析、推理内容提取与流式补全。

## Requirements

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

### Requirement: 多模型加权随机选择

系统 SHALL 把 `llm.json` 视为一个候选模型数组，并由 `boss-operation.ts` 的 `pickLlmConfigFromList()` 按权重加权随机地选出一个候选。选择器 MUST 过滤掉 `enabled` 为假或已在本轮 `blockModelSet`（已失败集合）中的候选，MUST 把每个候选的 `serveWeight` 夹逼到 `[1, 100]`，并按权重展开成「id 池」后用 `Math.random()` 均匀抽取；当数组仅含 1 个元素时 MUST 强制将其 `enabled` 置为 `true` 且 `serveWeight` 置为单元素默认权重（值为 `1`）；无可用候选时返回 `null`。

#### Scenario: 多候选按权重加权随机

- **WHEN** `llm.json` 含多个候选且部分被启用
- **THEN** 系统剔除 `!enabled` 及 `blockModelSet` 中的候选
- **THEN** 系统把各候选的 `serveWeight` 夹逼到 `[1, 100]`，权重多少就往 id 池放多少个该候选 id
- **THEN** 系统用 `Math.random()` 从 id 池均匀取一个，实现按权重的加权随机

#### Scenario: 单元素数组强制启用

- **WHEN** `llm.json` 数组只有 1 个元素
- **THEN** 系统强制把该元素 `enabled = true` 且 `serveWeight = 1` 后再参与选择

#### Scenario: 无可用候选返回 null

- **WHEN** 所有候选都被禁用或已加入 `blockModelSet`
- **THEN** `pickLlmConfigFromList()` 返回 `null`

### Requirement: 故障回退循环

系统 SHALL 在 `requestNewMessageContent()` 的 `while (!res)` 循环中承担多模型故障回退。每一轮 MUST 重新读取 `llm.json`、（在指定 `llmConfigIdForPick` 时）按 id 收窄候选、用 `pickLlmConfigFromList` 取一个模型并调用 `completes()`；成功则记录 `usage` token 并跳出循环，失败则把该模型 `id` 加入 `blockModelSet`、标记 `hasError` 并回到循环头重选下一个。当选择器返回 `null` 时系统 MUST 抛出 `CANNOT_FIND_A_USABLE_MODEL`。回复内容随后 MUST 按 ```` ```json ... ``` ```` 代码块解析并取其中的 `response` 字段作为待发送文本，解析失败或为空时触发埋点并抛错。

#### Scenario: 首选模型失败后回退到下一个

- **WHEN** 某一轮选中的模型调用 `completes()` 失败
- **THEN** 系统把该模型 `id` 加入 `blockModelSet` 并标记 `hasError`
- **THEN** 系统回到循环头重新读取配置并从剩余候选中另选一个模型重试

#### Scenario: 所有候选耗尽时抛错终止

- **WHEN** 所有候选都已被拉黑、`pickLlmConfigFromList` 返回 `null`
- **THEN** 系统抛出 `CANNOT_FIND_A_USABLE_MODEL` 并终止循环，而不进入死循环

#### Scenario: 解析 JSON 代码块取 response

- **WHEN** 某一轮 `completes()` 成功返回
- **THEN** 系统把回复当作 ```` ```json ... ``` ```` 代码块解析并取 `response` 字段作为要发送的文本
- **THEN** 若解析失败或 `response` 为空，系统触发 `gtag` 埋点并抛错

### Requirement: llm.json 配置字段

系统 SHALL 以 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 作为配置模板，模板 MUST 是仅含单个元素的数组，每个元素 MUST 支持字段 `providerCompleteApiUrl`（OpenAI 兼容 `baseURL`，须以 `http(s)://` 开头，默认 `""`）、`providerApiSecret`（作 `apiKey`，默认 `""`）、`model`（模型名，默认 `""`）、`friendlyName`（可选别名，默认 `""`，仅用于 `llm_model` 登记与展示，不参与请求）、`reasoningEffort`（深度思考强度，`""` / `low` / `medium` / `high`，默认 `""`）、`explanationMaxTokens`（解读最大输出 token，正整数，默认 `4096`）、`enabled`（是否参与候选池，默认 `true`）、`serveWeight`（加权随机权重，默认 `100`，运行时夹逼到 `[1,100]`）与 `_extra`（合并进请求体的扩展对象，默认 `{}`）。模板 MUST 不含 `id` 字段；`id` 仅在经 UI 保存时由 `uuid()` 现生成，而回退逻辑以 `id` 为键。

#### Scenario: 首次运行复制模板

- **WHEN** 用户首次运行、用户目录尚无 `llm.json`
- **THEN** 系统把单元素数组模板复制到用户配置目录，元素各字段取上述默认值（`friendlyName` 为空串、`reasoningEffort` 为空串、`explanationMaxTokens` 为 4096、`_extra` 为空对象）

#### Scenario: 手工直编的单模型缺少 id

- **WHEN** 用户手工直编、从未经 UI 保存的单模型配置里 `id` 为 `undefined`
- **THEN** 首轮 `blockModelSet.has(undefined)` 为假仍可用，一旦失败 `blockModelSet.add(undefined)` 即将其拉黑，循环随即以 `CANNOT_FIND_A_USABLE_MODEL` 终止

#### Scenario: 深度思考强度保存与回显

- **WHEN** 用户在 LLM 配置窗口选择「深度思考强度」并保存
- **THEN** `llm.json` 对应条目 MUST 写入 `reasoningEffort`，再次打开窗口 MUST 回显该选择
- **AND** 手工写入的 `_extra` MUST 在 UI 保存后保留

#### Scenario: 解读输出预算保存与回显

- **WHEN** 用户在 LLM 配置窗口设置「解读最大输出 token」并保存
- **THEN** `llm.json` 对应条目 MUST 写入 `explanationMaxTokens`，再次打开窗口 MUST 回显该值
- **AND** 旧配置缺少该字段时 SHALL 按 4096 处理

#### Scenario: DeepSeek 官网预设

- **WHEN** 用户选择由 DeepSeek 官网提供的预设
- **THEN** 「解读最大输出 token」SHALL 填为 8192

#### Scenario: 别名不影响请求参数

- **WHEN** 条目设置了 `friendlyName`
- **THEN** 发往服务商的请求体 MUST NOT 包含该字段，`completions.create()` 只使用 `baseURL`、`apiKey`、`model` 与既有的采样/推理参数

### Requirement: LLM 配置窗口与模拟测试窗口

系统 SHALL 在主进程提供两个 LLM 相关的 `BrowserWindow` 工厂。`createLlmConfigWindow()` MUST 创建 576×410、不可缩放的子窗加载 `#/llmConfig`，以模块级单例保存并在 `closed` 时置空；由 IPC `llm-config` 打开，保存时现场注册 `save-llm-config` 并以 `writeConfigFile('llm.json', configToSave)` 落盘关窗，另有 `check-if-llm-config-list-valid` 做保存前校验（数组非空、每个 `providerCompleteApiUrl` 匹配 `^http(s)?://`、多于一个时至少一个 `enabled`）。`createReadNoReplyReminderLlmMockWindow()` MUST 创建 600×800 的子窗加载 `#/readNoReplyReminderLlmMock`，把 `autoReminderConfig` 逐键拼进 URL `searchParams`；由 IPC `test-llm-config-effect` 打开并现场注册仅在此窗生命周期内有效的 `request-llm-for-test`（以 `RequestSceneEnum.testing` 复用同一条回退链路）与 `get-llm-config-for-test`（回读 `llm.json`），窗口 `closed` 时两者被 `removeHandler`。

自本变更起，这两个窗口的**模态属性取决于是否存在父窗口**：随主窗口打开时保持模态子窗行为，作为独立模式启动时以独立窗口呈现（见 `standalone-ui-modes`）。窗口尺寸、校验规则、回退链路复用与 handler 注销时机均不变。

#### Scenario: 打开并保存配置窗口

- **WHEN** 用户经 IPC `llm-config` 打开配置窗
- **THEN** 系统创建加载 `#/llmConfig` 的单例子窗
- **WHEN** 渲染层提交配置且通过 `check-if-llm-config-list-valid` 校验
- **THEN** 系统以 `writeConfigFile('llm.json', ...)` 落盘并关闭窗口

#### Scenario: 保存前校验拦截非法配置

- **WHEN** 待保存的配置数组为空、某个 `providerCompleteApiUrl` 不匹配 `^http(s)?://`、或多于一个候选却无任何 `enabled`
- **THEN** `check-if-llm-config-list-valid` 判定不通过，阻止保存

#### Scenario: 模拟测试复用回退链路

- **WHEN** 用户经 IPC `test-llm-config-effect` 打开模拟测试窗并触发 `request-llm-for-test`
- **THEN** 系统以 `RequestSceneEnum.testing` 调 `requestNewMessageContent`，复用与已读不回相同的多模型加权随机与故障回退链路，并同样落一条用量记录
- **WHEN** 该窗口关闭
- **THEN** `request-llm-for-test` 与 `get-llm-config-for-test` 两个 handler 被 `removeHandler`

#### Scenario: 独立模式下无父窗口

- **WHEN** 以独立模式启动 LLM 配置或模拟测试界面
- **THEN** 窗口 SHALL 成功创建并以独立窗口呈现，保存与校验行为 SHALL 与随主窗口打开时一致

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

### Requirement: 推理过程的提取

系统 SHALL 提供 `extractReasoningContent(completion)`，从 `choices[0].message` 中依次尝试 `reasoning_content`、`reasoning`、`reasoning_details[].text`，返回 trim 后的纯文本；都没有时 MUST 返回空字符串。该函数 MUST NOT 读取或替代 `content`，推理过程不得参与业务判定。

#### Scenario: DeepSeek/Qwen 的 reasoning_content

- **WHEN** `message.reasoning_content` 是非空字符串
- **THEN** 返回该字符串（去除首尾空白）

#### Scenario: OpenRouter 的 reasoning

- **WHEN** 没有 `reasoning_content`，但 `message.reasoning` 是非空字符串
- **THEN** 返回该字符串

#### Scenario: reasoning_details 数组

- **WHEN** 前两者缺失，`message.reasoning_details` 是含 `text` 的数组
- **THEN** 按顺序拼接各段 `text` 返回

#### Scenario: 没有推理内容

- **WHEN** 三个字段都缺失或为空
- **THEN** MUST 返回空字符串，调用方据此隐藏查看入口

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

### Requirement: LLM 用量记录脱敏落盘

系统 SHALL 在每次 LLM 请求（无论成功与否）后，于 `requestNewMessageContent()` 的 `finally` 中调用 `recordGptCompletionRequest()`，把一条用量记录交给 `@geekgeekrun/sqlite-plugin` 的 `saveGptCompletionRequestRecord()`；后者作为 daemon HTTP 客户端，将记录 POST 到 `/api/records/llm-usage`，由守护进程侧持久化服务写入本地 SQLite。守护进程 MUST 在保存前完成三件事：用请求所用的 `providerCompleteApiUrl`、API-KEY 原文与 `model` 计算 `modelHashId`（`SHA-256`）；以脱敏值替换待落库的 `providerApiSecret`；按 `modelHashId` 向 `llm_model` 登记模型（已存在则跳过）。记录 MUST 携带 `RequestSceneEnum` 场景码（`testing=1`、`readNoReplyAutoReminder=2`、`geekAutoStartChatWithBoss=3`）标记来源，并从 `completion.usage` 摘取 `completionTokens/promptTokens/promptCacheHitTokens/promptCacheMissTokens/totalTokens` 等字段，同时写入 `modelHashId`。持久化层 MUST NOT 保存 API-KEY 原文；向服务商发起请求时仍使用配置中的明文密钥，脱敏只作用于落库。

#### Scenario: 每次请求都落一条记录

- **WHEN** 一次 LLM 请求结束（无论成功或失败）
- **THEN** `finally` 分支调用 `recordGptCompletionRequest()`，把服务商地址、模型名、`modelHashId`、脱敏密钥、各类 token 计数、起止时间、是否出错、错误信息与场景码写入 `LlmModelUsageRecord`

#### Scenario: 场景码区分入口

- **WHEN** 记录由已读不回自动复聊触发
- **THEN** 记录写入 `RequestSceneEnum.readNoReplyAutoReminder`（值 `2`）
- **WHEN** 记录由「模拟测试」页的 IPC `request-llm-for-test` 触发
- **THEN** 记录写入 `RequestSceneEnum.testing`（值 `1`）

#### Scenario: 密钥脱敏入库

- **WHEN** 用户填写的模型密钥随请求一并落库
- **THEN** `llm_model_usage_record.providerApiSecret` 与 `llm_model.providerApiSecret` MUST 为脱敏值，MUST NOT 为密钥原文

#### Scenario: 用量落盘前登记模型

- **WHEN** 一次 LLM 请求首次使用某个服务商地址、密钥与模型的组合
- **THEN** 守护进程持久化服务 MUST 先按 `modelHashId` 在 `llm_model` 中登记一行，再写入引用该哈希的用量记录

#### Scenario: 别名随模型登记

- **WHEN** 请求使用的 `llm.json` 条目带有 `friendlyName`，且该 `modelHashId` 首次登记
- **THEN** `llm_model.friendlyName` MUST 写入该别名；条目未提供别名时 MUST 落库为 `NULL`

### Requirement: 简历解析请求的用量记录与场景码

简历文件的结构化解析请求 SHALL 与其他 LLM 请求一样记录用量：无论成功或失败，请求结束后 MUST 经 `recordGptCompletionRequest()` 把服务商地址、模型名、`modelHashId`、脱敏密钥、token 计数、起止时间、是否出错与错误信息写入 `LlmModelUsageRecord`。

该请求 MUST 携带独立场景码 `RequestSceneEnum.resumeParsing`（值 `4`），以便在用量统计中与已读不回提醒（`2`）和自动开聊（`3`）区分。解析请求的失败 MUST 仍落一条带错误信息的记录，MUST NOT 因记录失败中断导入流程或改变错误提示。

#### Scenario: 解析成功记录用量

- **WHEN** 一次简历文件解析请求成功返回
- **THEN** 系统 SHALL 写入一条场景码为 `4` 的 LLM 用量记录
- **AND** 记录 SHALL 包含本次请求的 token 计数与脱敏后的密钥

#### Scenario: 解析失败仍记录

- **WHEN** 解析请求因网络、鉴权或模型拒绝而失败
- **THEN** 系统 SHALL 写入一条场景码为 `4`、`hasError` 为真的用量记录
- **AND** 导入对话框 SHALL 展示本次失败原因

#### Scenario: 记录失败不影响导入

- **WHEN** 用量记录写入失败
- **THEN** 系统 MUST NOT 因此中断解析或改变解析结果的成败判定

### Requirement: 简历字段编辑请求的用量记录与场景码

简历编辑器的字段级 AI 辅助（润色 / 简化 / 扩写 / 总结 / AI 编辑）请求 SHALL 与其他 LLM 请求一样记录用量：无论成功或失败，请求结束后 MUST 经 `recordGptCompletionRequest()` 写入服务商地址、模型名、`modelHashId`、脱敏密钥、token 计数、起止时间、是否出错与错误信息。

该请求 MUST 携带独立场景码 `RequestSceneEnum.resumeEditing`（值 `5`），以便与简历解析（`4`）、已读不回提醒（`2`）和自动开聊（`3`）区分。请求失败 MUST 仍落一条带错误信息的记录；记录失败 MUST NOT 中断字段编辑或改变其成败判定。

#### Scenario: 字段编辑成功记录用量

- **WHEN** 一次字段级 AI 辅助请求成功返回
- **THEN** 系统 SHALL 写入一条场景码为 `5` 的 LLM 用量记录
- **AND** 记录 SHALL 包含本次请求的 token 计数与脱敏后的密钥

#### Scenario: 字段编辑失败仍记录

- **WHEN** 字段级 AI 辅助请求失败
- **THEN** 系统 SHALL 写入一条场景码为 `5`、`hasError` 为真的用量记录
- **AND** 字段内容 SHALL 保持原样

#### Scenario: 记录失败不影响字段编辑

- **WHEN** 用量记录写入失败
- **THEN** 系统 MUST NOT 因此中断字段编辑或改变预览/应用的流程

### Requirement: 大模型配置窗口逐条连接测试

系统 SHALL 在 `#/llmConfig` 的每个模型条目左侧操作列提供独立的「测试连接」按钮，位置在删除按钮之后；只有一个条目时也 MUST 展示。按钮 MUST 有可访问名称，并通过悬停提示说明用途。

- 点击测试 MUST 使用该条目当前表单值（Base URL、model、API Secret、推理强度、`_extra`）发起一次真实连接测试，MUST NOT 保存 `llm.json`、MUST NOT 关闭窗口。
- 测试逻辑 MUST 与向导的「测试连接」共用同一实现（`testLlmConnection`）：校验 http(s) URL 与 model、30 秒超时、识别只返回推理内容的情况。
- 成功/失败结果 MUST 在条目内（Base URL 下方）展示，同时 MUST 通过消息提示告知用户；失败 MUST NOT 阻止继续编辑或保存。
- 测试进行中 MUST 只对当前条目显示 loading，并临时禁用其它条目的测试按钮；结束后恢复。
- 主进程 MUST 在配置窗口生命周期内注册 `llm-config:test` handler，并在窗口关闭或 IPC 注销时移除。

#### Scenario: 单条目也能测试

- **WHEN** `llm.json` 只有一个模型条目，用户打开大模型配置窗口
- **THEN** 该条目左侧 MUST 展示「测试连接」按钮

#### Scenario: 测试成功展示结果

- **WHEN** 用户填写合法 Base URL 与 model 后点击测试，服务商返回正常内容
- **THEN** 条目内和消息提示 MUST 展示「连接成功：……」；窗口保持打开，`llm.json` 不变

#### Scenario: 测试失败可继续修改

- **WHEN** 测试因网络、鉴权或模型名错误失败
- **THEN** 条目内和消息提示 MUST 展示失败原因；用户仍可修改表单或点击「确定」保存

#### Scenario: 测试不写盘

- **WHEN** 用户点击测试后直接关闭窗口或点击「取消」
- **THEN** `llm.json` MUST 保持原样

### Requirement: 推理模型预置输出预算与截断提示

deepseek-reasoner（DeepSeek-R1）预设的「解读最大输出 token」MUST 为 32768：推理模型的思考过程计入 `max_tokens`，8192 会让列表判定的分类输出中途截断。

- AI 职位筛选请求到 `finish_reason === 'length'` 的响应时 MUST 视为输出被截断，最终错误信息 MUST 提示「调大『解读最大输出 token』或减少『每次分析职位数』」。
- 列表判定结果解析出合法 JSON 但缺少 `match`/`mismatch`/`unknown` 数组时（含截断后只抠出内层记录对象的情况），错误信息 MUST 同样携带上述指引，MUST NOT 静默把整批职位降级为 unknown。

#### Scenario: 截断响应给出可操作提示

- **WHEN** 模型响应 `finish_reason` 为 `length`，或解析出的 JSON 缺少分类数组
- **THEN** 重试仍失败后弹出的「AI 职位筛选失败，任务已停止」详情里 MUST 包含减少「每次分析职位数」或调大「解读最大输出 token」的指引
