## ADDED Requirements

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
