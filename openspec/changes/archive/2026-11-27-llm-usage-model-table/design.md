## Context

- 当前唯一的用量写入链：`boss-operation.ts` 组装 `llmRequestRecord` → `recordGptCompletionRequest()`（`llm-request-log.ts`）→ `saveGptCompletionRequestRecord()`（`sqlite-plugin/src/handlers.ts`，daemon HTTP 客户端）→ `POST /api/records/llm-usage` → `packages/daemon/src/data/persistence-write.service.ts` → `LlmModelUsageRecord` 实体。
- 实体与迁移在 rebase 后已从 `sqlite-plugin` 迁到 `packages/daemon/src/entities/` 与 `packages/daemon/src/migrations/`，`init-db.ts` 持有实体与迁移注册表；`sqlite-plugin` 只剩 HTTP 包装，不再直接打开数据库。
- 当前没有任何读取 `llm_model_usage_record` 的代码；模型配置由 `llm.json` 维护，UI 的模型配置页只读写该 JSON，删除条目不触碰数据库。
- 脱敏展示已存在于 `ReadNoReplyReminderLlmMock/index.vue` 的 `formatApiSecret()`：`ollama` 原样、长度 ≥ 8 时为 `前4位***后4位`、否则 `***`。
- 数据层约定：`synchronize: false`，schema 只由迁移演进；`down()` 一律空实现；视图由迁移按 `ViewEntity.expression` 物化。
- 调度与并发：守护进程是数据库唯一打开方与唯一写入方。

## Goals / Non-Goals

**Goals:**

- 用量写入路径完成「哈希 → 脱敏 → 模型登记 → 写用量」的原子化顺序，调用方无需感知。
- 迁移在旧库上可重复执行且幂等：同一模型只登记一行、每条历史用量都有 `modelHashId`。
- 读取入口统一为 `v_llm_model_usage_record`，模型维度与用量字段一次取全。

**Non-Goals:**

- 不新增/改造模型配置 UI（`friendlyName` 仅支持通过 `llm.json` 手工配置；UI 后续可加输入框）。
- 本版本不删除用量表的三列冗余字段；删除是后续变更。
- 不做密钥可逆加密；脱敏后不可还原。
- 不改造 `formatApiSecret` 的展示语义（配置页仍需展示未脱敏配置的掩码形式）。

## Decisions

### 1. 哈希/脱敏/登记集中在守护进程的 `saveGptCompletionRequestRecord()`

在 `packages/daemon/src/data/persistence-write.service.ts` 的该函数内完成全部加工，而不是在 `boss-operation.ts`、`recordGptCompletionRequest()` 或 `sqlite-plugin` 的 HTTP 包装层。

- 理由：调用方只需按现状传服务商地址、密钥原文与模型名；任何入口经 daemon 落库都会经过同一处，未来新增调用方也不会漏掉登记或误存明文。
- 备选：在 `boss-operation.ts` 计算后传 `modelHashId`。否决——新增调用方需要复制逻辑，且明文仍可能被其它路径写入。
- 备选：在 `sqlite-plugin` 包装层加工。否决——它只是 HTTP 客户端，且其它客户端（如未来的 SDK）会绕过它。

### 2. 脱敏算法复用现有展示逻辑

把 `formatApiSecret()` 的规则提取为共享函数 `packages/utils/api-secret.mjs` 导出 `maskApiSecret()`，守护进程持久化服务与渲染层共用（渲染层改为从 `@geekgeekrun/utils/api-secret.mjs` 引入）。

- 规则保持不变：`ollama` 原样；长度 ≥ 8 → 首 4 + `***` + 末 4；否则 `***`；空/非字符串 → 空串。
- 理由：用户明确要求按现有展示逻辑存储；共享实现避免两处规则漂移。`packages/utils` 已是渲染层与 daemon 共同依赖的 ESM 工具包。
- 备选：只在 daemon 内复制一份。否决——两处规则迟早不一致。

### 3. `modelHashId` 生成

`sha256(providerCompleteApiUrl + providerApiSecret 原文 + model)`，小写十六进制（64 字符），不加分隔符，严格按需求定义。

- 设计记录：无分隔符在理论上存在拼接歧义（`ab`+`c` 与 `a`+`bc`），但 URL 以 `http(s)://` 开头且模型名/密钥有固定形态，实际碰撞风险可忽略；如未来需消除歧义，必须换新列或版本化哈希，不能静默改算法。
- 空密钥/空模型：按空串参与拼接，保证旧数据也能算出稳定哈希。

### 4. 模型登记用 `INSERT OR IGNORE` 语义

守护进程持久化服务对本次要写的记录先去重 `modelHashId`，再对 `llm_model` 执行插入并忽略主键冲突；已存在时**不更新**（包括 `friendlyName`）。

- 理由：需求是「存在则不必再存」；不更新可避免同一模型被不同配置条目的别名来回覆盖。别名如需修改，属于后续人工维护能力。

### 5. 迁移在 TypeScript 中做数据回填

SQLite 无内置 SHA-256，`packages/daemon/src/migrations/` 下新迁移的 `up()` 用 `queryRunner.query` 读旧行、在 JS 里计算哈希与脱敏值，再批量写回。

顺序：

1. `CREATE TABLE IF NOT EXISTS llm_model (...)`；
2. `llm_model_usage_record` 增加可空 `modelHashId varchar`；
3. 读取全部旧行（`id, providerCompleteApiUrl, model, providerApiSecret`），按哈希分组去重后写 `llm_model`（掩码密钥、`friendlyName = NULL`）；
4. 逐行 `UPDATE llm_model_usage_record SET modelHashId = ?, providerApiSecret = ?`；
5. `CREATE INDEX IF NOT EXISTS idx_llm_model_usage_record_modelHashId ON llm_model_usage_record(modelHashId)`；
6. 从 `VLlmModelUsageRecord` 的 `expression` 建视图。

- 幂等性：`CREATE TABLE/INDEX IF NOT EXISTS`；`modelHashId` 用 `hasColumn` 判断后再加；回填只处理 `modelHashId IS NULL` 的行；`llm_model` 插入用 `INSERT OR IGNORE`。
- 空 `providerApiSecret`（旧列可空）：登记行密钥存 `NULL`，哈希用空串计算。
- 备选：纯 SQL 迁移 + 自定义函数。否决——better-sqlite3 默认不注册 sha256，依赖扩展不可控。

### 6. 视图形状

`v_llm_model_usage_record` 以用量表为主表，显式列出用量字段（`id/tokens/时间/hasError/errorMessage/requestScene/modelHashId`），再 `LEFT JOIN llm_model` 取 `providerCompleteApiUrl/model/providerApiSecret/friendlyName`，**不**选用量表上的三列旧字段，避免同名重复列。

- 理由：视图就是新的读取契约；旧列是降级兼容残留，不应出现在读取面上。
- TypeORM 侧新增 `VLlmModelUsageRecord`（`@ViewEntity`，`expression` 写死），与既有 5 个视图一致。

### 7. 三列冗余字段继续写入

守护进程持久化服务仍写 `providerCompleteApiUrl`/`model`/`providerApiSecret`（后者为脱敏值），仅服务于旧版本回退读取；后续删除迁移另行规划，届时先把视图改为只依赖 `llm_model`（本设计已满足）。

### 8. `friendlyName` 的入口

`llm.json` 条目新增可选 `friendlyName`，`boss-operation.ts` 把它一并放入用量 payload；守护进程持久化服务仅在**首次登记**时写入 `llm_model`。模板文件补一个空串默认值。配置 UI 不改。

## Risks / Trade-offs

- [迁移不可逆，明文一旦脱敏无法恢复] → 发布说明明确提示；建议升级前由用户自行备份数据库；`down()` 保持空实现。
- [旧库改写大量行导致升级首启变慢] → 迁移按批读取/更新；用量表通常为万级以内，单事务可接受；后续可加进度日志。
- [同一模型因更换密钥产生多行，用户可能误以为重复] → `modelHashId` 的语义就是「地址+密钥+模型」组合；别名与展示可帮助区分，设计上不做合并。
- [脱敏值可能让两个首尾相同的密钥难以肉眼区分] → 哈希仍唯一；如需区分，可在 UI 展示 `modelHashId` 前 8 位。
- [未来删除旧列时视图/实体不同步] → 本设计的视图不引用旧列，删除迁移只需重建视图并同步实体；已记录为后续变更。
- [`INSERT OR IGNORE` 掩盖字段拼写错误] → 仅用于主键冲突场景，且迁移与 handler 都有测试覆盖插入/跳过两条路径。

## Migration Plan

1. 升级应用：`migrationsRun: true` 在守护进程首次打开数据库时自动执行新迁移（迁移注册于 `packages/daemon/src/data/init-db.ts`）。
2. 迁移后自检：`SELECT COUNT(*) FROM llm_model` 应等于旧用量表中不同 `(url, 密钥, 模型)` 组合数；`SELECT COUNT(*) FROM llm_model_usage_record WHERE modelHashId IS NULL` 应为 0（新写入前）。
3. 回滚策略：代码可回退到旧版本（旧列仍在，且旧版本只读 `providerApiSecret`，拿到的是脱敏值——可展示但无法再作为密钥使用）；数据库层面不提供恢复明文。
4. 后续版本（独立变更）：确认无旧版本回退需求后，删除三列并重建视图。

## Open Questions

- 是否在下一版本为 `friendlyName` 增加模型配置 UI 输入框？不影响本变更的 specs 与任务拆分。
