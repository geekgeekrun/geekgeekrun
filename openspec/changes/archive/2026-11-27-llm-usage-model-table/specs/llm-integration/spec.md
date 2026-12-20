## REMOVED Requirements

### Requirement: LLM 用量日志落盘

**Reason**: 该需求以「密钥明文原样写入」为行为契约，与本次的数据合规目标冲突；其记录、场景码与 token 采集职责由新增的「LLM 用量记录脱敏落盘」承接。
**Migration**: 用量记录改为携带 `modelHashId` 并保存脱敏后的密钥；历史明文由数据库迁移就地脱敏，读取统一改走 `v_llm_model_usage_record`。

## ADDED Requirements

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

## MODIFIED Requirements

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
