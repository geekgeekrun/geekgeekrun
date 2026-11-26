## 1. 共享工具与实体

- [x] 1.1 新建 `packages/utils/api-secret.mjs` 与 `api-secret.d.mts`，导出 `maskApiSecret()`，规则与 `ReadNoReplyReminderLlmMock` 的 `formatApiSecret` 一致（`ollama` 原样、≥8 位首尾各 4 位、否则 `***`、空值为空串）；补 `api-secret.test.mjs` 覆盖这 5 个用例，并在 devbox 跑该测试文件通过
- [x] 1.2 把 `packages/ui/src/renderer/src/page/ReadNoReplyReminderLlmMock/index.vue` 的本地 `formatApiSecret` 改为引入 `maskApiSecret`；确认渲染进程类型检查/build 不因该 import 失败
- [x] 1.3 新建 `packages/daemon/src/utils/model-hash.ts` 导出 `getModelHashId(url, rawSecret, model)`（小写 SHA-256 十六进制，null 按空串）；补 `model-hash.test.ts`，验证同输入稳定、换密钥/换模型/换地址均变化、空值按空串
- [x] 1.4 新建 `packages/daemon/src/entities/LlmModel.ts`：`@PrimaryColumn()` `modelHashId`、`providerCompleteApiUrl`、`model`、可空 `providerApiSecret`、可空 `friendlyName`；确认 TypeORM 生成的表名为 `llm_model`
- [x] 1.5 修改 `packages/daemon/src/entities/LlmModelUsageRecord.ts`：新增可空 `modelHashId` 列并加 `@Index()`，保留现有三列与既有联合索引
- [x] 1.6 新建 `packages/daemon/src/entities/VLlmModelUsageRecord.ts`：以用量表为主表、显式列出用量列 + `LEFT JOIN llm_model` 取 `providerCompleteApiUrl/model/providerApiSecret/friendlyName`，不选旧三列；确认 `expression` 可在 SQLite 执行
- [x] 1.7 在 `packages/daemon/src/data/init-db.ts` 的 `entities` 数组注册 `LlmModel` 与 `VLlmModelUsageRecord`；在 devbox 运行 `pnpm --filter @geekgeekrun/daemon build` 通过

## 2. 数据库迁移

- [x] 2.1 新建 `packages/daemon/src/migrations/1794600000000-AddLlmModelTableAndHash.ts`：`CREATE TABLE IF NOT EXISTS llm_model`、按 `hasColumn` 判断后为 `llm_model_usage_record` 加可空 `modelHashId`、`CREATE INDEX IF NOT EXISTS IDX_llm_model_usage_record_modelHashId`
- [x] 2.2 在迁移内实现回填：读取旧用量行的 `id/providerCompleteApiUrl/model/providerApiSecret`，按 `getModelHashId` 去重后 `INSERT OR IGNORE` 登记 `llm_model`（密钥存 `maskApiSecret` 结果、`friendlyName` 为 `NULL`），再逐行 `UPDATE` 用量行的 `modelHashId` 与脱敏 `providerApiSecret`，只处理 `modelHashId IS NULL` 的行
- [x] 2.3 在迁移内 `DROP VIEW IF EXISTS v_llm_model_usage_record` 后按 `VLlmModelUsageRecord.expression` 创建视图；确认视图列名无重复
- [x] 2.4 在 `packages/daemon/src/data/init-db.ts` 的 `migrations` 数组按时间戳顺序注册新迁移；在 devbox 运行 `pnpm --filter @geekgeekrun/daemon build` 通过
- [x] 2.5 新增 `1794600000000-AddLlmModelTableAndHash.test.ts`（仿 `AddSalaryTypeToJobInfo.test.ts`）：先插入含明文密钥与重复模型的旧样例行再跑迁移，断言 `llm_model` 行数等于去重组合数、所有用量行 `modelHashId` 非空、`providerApiSecret` 已非明文；在 devbox 跑该测试文件通过
- [x] 2.6 在同一测试中断言迁移幂等：对已迁移数据库再执行一次 `up()`，行数与列不重复、不报错

## 3. 用量写入路径

- [x] 3.1 改造 `packages/daemon/src/data/persistence-write.service.ts` 的 `saveGptCompletionRequestRecord()`：逐字段白名单拷贝（`id` 与 `friendlyName` 不落到用量实体）、计算 `modelHashId`、把 `providerApiSecret` 换成 `maskApiSecret` 结果、按 `modelHashId` 去重后向 `llm_model` 执行 `INSERT OR IGNORE`（已有则跳过、不更新别名），再写入带 `modelHashId` 的用量记录
- [x] 3.2 新增 `packages/daemon/src/data/llm-model-registry.test.ts`：同一模型写两条用量，断言 `llm_model` 只有一行、两条用量 `modelHashId` 相同、库中查不到密钥原文、`id`/`friendlyName` 未落到用量实体；在 devbox 跑该测试文件通过
- [x] 3.3 修改 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts`：把 `llmConfig.friendlyName`（可选）随记录传给 handler，并修正记录类型中无效的 `providerApiSecretMd5` 引用；确认类型检查通过
- [x] 3.4 在 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 模板补 `"friendlyName": ""`；确认首次运行复制出的配置含该字段且不影响既有请求参数

## 4. 读取路径与降级兼容

- [x] 4.1 在 `llm-model-registry.test.ts` 中断言 `v_llm_model_usage_record`：返回 token/时间/错误字段与模型维度字段；构造 `modelHashId` 为空的用量行，断言模型列返回 `NULL` 而不丢行
- [x] 4.2 断言 handler 仍写入 `providerCompleteApiUrl`/`model`/脱敏 `providerApiSecret`，旧版本仅读这三列时不报错（可正常展示脱敏值）
- [x] 4.3 全仓搜索 `LlmModelUsageRecord` 的读取点，确认没有绕过视图的实现；若有，改为查询 `VLlmModelUsageRecord`

## 5. 校验与收尾

- [x] 5.1 在 devbox 跑本次涉及的测试文件（utils/api-secret、model-hash、迁移、llm-model-registry）全部通过
- [x] 5.2 运行 `openspec validate llm-usage-model-table --strict` 通过
- [x] 5.3 在变更说明中记录「后续版本删除三列冗余字段」为独立变更，不在本次实现；如需，另建 proposal
