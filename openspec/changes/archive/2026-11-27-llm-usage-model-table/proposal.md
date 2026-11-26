## Why

当前 `llm_model_usage_record` 每条记录直接保存 API-KEY 明文（不合规），并把服务商地址、模型名、密钥在每条请求上重复存储；同一个模型无法聚合，模型配置被删除后历史用量也失去可解释的模型信息。把模型维度抽成一张以内容哈希为主键的登记表，可以让用量记录只保留一个外键，并从根本上停止明文密钥落库。

## What Changes

- 新增基础表 `llm_model`：主键 `modelHashId = SHA-256(providerCompleteApiUrl + API-KEY 原文 + model)`，列含 `providerCompleteApiUrl`、`model`、脱敏后的 `providerApiSecret`、可空的 `friendlyName`。每次 LLM 请求落用量前按「存在即跳过」登记一次；删除 `llm.json` 中的模型配置不影响该表数据。
- 新增迁移：建 `llm_model` 表，从 `llm_model_usage_record` 读取既有行回填初始数据（同 URL/密钥/模型的记录只登记一行），并为用量表加 `modelHashId` 列、索引与回填值。
- **BREAKING（数据合规）**：同一迁移把 `llm_model_usage_record.providerApiSecret` 与新建的 `llm_model.providerApiSecret` 一并改为脱敏存储；明文不再保留，迁移不提供回滚。
- 写入路径 `saveGptCompletionRequestRecord()` 在保存前计算 `modelHashId`、脱敏密钥、登记 `llm_model`，并把 `modelHashId` 写入用量记录；请求本身仍使用配置中的明文密钥，脱敏只作用于持久化。
- 新增只读视图 `v_llm_model_usage_record`（`LEFT JOIN llm_model`），作为用量记录的读取入口；项目当前没有用量记录读取方，后续读取一律走该视图。
- `providerCompleteApiUrl` / `model` / `providerApiSecret` 三列暂时保留在 `llm_model_usage_record` 上，仅用于本版本降级兼容；后续版本在功能稳定后再删除。

## Capabilities

### New Capabilities
<!-- 无新增能力 -->

### Modified Capabilities
- `data-persistence`：实体与表结构新增 `llm_model` 及 `modelHashId`；只读视图新增 `v_llm_model_usage_record`；迁移演进增加本迁移与回填/脱敏规则。
- `llm-integration`：LLM 用量日志落盘改为脱敏存储并登记模型表；`llm.json` 增加可选 `friendlyName` 字段（用于模型别名登记）。

## Impact

- `packages/sqlite-plugin`：新增 `LlmModel` 实体、`VLlmModelUsageRecord` 视图实体、密钥脱敏/哈希工具、新迁移；修改 `LlmModelUsageRecord` 实体、`handlers.ts`、`index.ts`。
- `packages/ui`：`llm-request-log.ts` / `boss-operation.ts` 保持现有调用，可传递可选 `friendlyName`；模型配置窗口与模拟页继续展示配置中的密钥，展示逻辑不变。
- 数据库：新增表与视图、新增索引；既有 `llm_model_usage_record` 数据被就地改写（密钥脱敏），不可回滚。
- 不影响 `llm.json` 的删除/编辑行为，也不改写其它表。
