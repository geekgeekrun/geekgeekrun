# llm-integration Specification

## Purpose
TBD - created by archiving change baseline-project-state. Update Purpose after archive.
## Requirements
### Requirement: LLM 请求封装

系统 SHALL 通过 `packages/utils/gpt-request.mjs` 的 `completes({ baseURL, apiKey, model }, messages)` 作为整个 LLM 集成对外的唯一出口。该封装 MUST 直接使用官方 `openai` SDK：用 `baseURL`、`apiKey` 构造 `new OpenAI(...)` 客户端，把 `model` 与调用方传入的 `messages` 一起交给 `openai.chat.completions.create()`，并返回完整的 `completion` 对象（含 `usage`）。请求中 `frequency_penalty: 0`、`max_tokens: 100`、`temperature: 0.1` 三个采样参数 MUST 硬编码在封装内、不可经配置调整；模型名、接口地址、密钥则一律来自配置、不写死。

#### Scenario: 以模型三元组与消息发起补全

- **WHEN** 调用方以 `{ baseURL, apiKey, model }` 与 `messages` 调用 `completes()`
- **THEN** 系统用 `baseURL` 与 `apiKey` 新建一个 `OpenAI` 客户端（每次调用都新建、无复用/连接池）
- **THEN** 系统以注入的 `messages`、`model` 并附带硬编码的 `frequency_penalty: 0`、`max_tokens: 100`、`temperature: 0.1` 调用 `chat.completions.create()`
- **THEN** 系统把 `completion.choices[0].message.content` 打印到 stdout，并原样返回完整 `completion` 对象，取 `choices`、解析回复、读 `usage` 均交由调用方处理

#### Scenario: 采样参数不可配置

- **WHEN** 用户在配置中仅能填写 `baseURL`、`apiKey`、`model`
- **THEN** 单次回复被 `max_tokens: 100` 截断在约 100 token 内、`temperature: 0.1` 使输出高度确定，且这两项无法通过任何配置项调整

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

### Requirement: LLM 用量日志落盘

系统 SHALL 在每次 LLM 请求（无论成功与否）后，于 `requestNewMessageContent()` 的 `finally` 中调用 `recordGptCompletionRequest()`，把一条用量记录写入本地 SQLite。该记录 MUST 经由 `llm-request-log.ts` 懒加载并缓存数据源初始化、再交给 `saveGptCompletionRequestRecord()` 底层 handler，handler MUST 只做 `new LlmModelUsageRecord()` 后逐键拷贝并 `save()`、不做加工或脱敏。记录 MUST 携带 `RequestSceneEnum` 场景码（`testing=1`、`readNoReplyAutoReminder=2`、`geekAutoStartChatWithBoss=3`）标记来源，并从 `completion.usage` 摘取 `completionTokens/promptTokens/promptCacheHitTokens/promptCacheMissTokens/totalTokens` 等字段。密钥 `providerApiSecret` MUST 以明文原样写入记录。

#### Scenario: 每次请求都落一条记录

- **WHEN** 一次 LLM 请求结束（无论成功或失败）
- **THEN** `finally` 分支调用 `recordGptCompletionRequest()`，把服务商地址、模型名、密钥、各类 token 计数、起止时间、是否出错、错误信息与场景码写入 `LlmModelUsageRecord`

#### Scenario: 场景码区分入口

- **WHEN** 记录由已读不回自动复聊触发
- **THEN** 记录写入 `RequestSceneEnum.readNoReplyAutoReminder`（值 `2`）
- **WHEN** 记录由「模拟测试」页的 IPC `request-llm-for-test` 触发
- **THEN** 记录写入 `RequestSceneEnum.testing`（值 `1`）

#### Scenario: 密钥明文入库

- **WHEN** 用户填写的模型密钥随请求一并落库
- **THEN** `providerApiSecret` 以明文存入本地数据库，handler 不做哈希或脱敏（实体上并不存在 `providerApiSecretMd5` 列，相关 `Omit` 键为无效引用）

### Requirement: llm.json 配置字段

系统 SHALL 以 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 作为配置模板，模板 MUST 是仅含单个元素的数组，每个元素 MUST 支持字段 `providerCompleteApiUrl`（OpenAI 兼容 `baseURL`，须以 `http(s)://` 开头，默认 `""`）、`providerApiSecret`（作 `apiKey`，默认 `""`）、`model`（模型名，默认 `""`）、`enabled`（是否参与候选池，默认 `true`）、`serveWeight`（加权随机权重，默认 `100`，运行时夹逼到 `[1,100]`）与 `_extra`（预留扩展对象，默认 `{}`）。模板 MUST 不含 `id` 字段；`id` 仅在经 UI 保存时由 `uuid()` 现生成，而回退逻辑以 `id` 为键。

#### Scenario: 首次运行复制模板

- **WHEN** 用户首次运行、用户目录尚无 `llm.json`
- **THEN** 系统把单元素数组模板复制到用户配置目录，元素各字段取上述默认值

#### Scenario: 手工直编的单模型缺少 id

- **WHEN** 用户手工直编、从未经 UI 保存的单模型配置里 `id` 为 `undefined`
- **THEN** 首轮 `blockModelSet.has(undefined)` 为假仍可用，一旦失败 `blockModelSet.add(undefined)` 即将其拉黑，循环随即以 `CANNOT_FIND_A_USABLE_MODEL` 终止

### Requirement: LLM 配置窗口与模拟测试窗口

系统 SHALL 在主进程提供两个 LLM 相关的 `BrowserWindow` 工厂。`createLlmConfigWindow()` MUST 创建 576×410、不可缩放的模态子窗加载 `#/llmConfig`，以模块级单例保存并在 `closed` 时置空；由 IPC `llm-config` 打开，保存时现场注册 `save-llm-config` 并以 `writeConfigFile('llm.json', configToSave)` 落盘关窗，另有 `check-if-llm-config-list-valid` 做保存前校验（数组非空、每个 `providerCompleteApiUrl` 匹配 `^http(s)?://`、多于一个时至少一个 `enabled`）。`createReadNoReplyReminderLlmMockWindow()` MUST 创建 600×800 的模态子窗加载 `#/readNoReplyReminderLlmMock`，把 `autoReminderConfig` 逐键拼进 URL `searchParams`；由 IPC `test-llm-config-effect` 打开并现场注册仅在此窗生命周期内有效的 `request-llm-for-test`（以 `RequestSceneEnum.testing` 复用同一条回退链路）与 `get-llm-config-for-test`（回读 `llm.json`），窗口 `closed` 时两者被 `removeHandler`。

#### Scenario: 打开并保存配置窗口

- **WHEN** 用户经 IPC `llm-config` 打开配置窗
- **THEN** 系统创建加载 `#/llmConfig` 的模态单例子窗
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

<!-- P5 standalone-assistant-modes delta -->
## MODIFIED Requirements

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
