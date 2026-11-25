## 1. 共享工具与实体

- [ ] 1.1 新建 `packages/sqlite-plugin/src/utils/api-secret.ts` 导出 `maskApiSecret()`，规则与 `ReadNoReplyReminderLlmMock` 的 `formatApiSecret` 一致（`ollama` 原样、≥8 位首尾各 4 位、否则 `***`、空值为空串）；用 `node -e` 跑这 5 个用例并确认输出
- [ ] 1.2 新建 `packages/sqlite-plugin/src/utils/model-hash.ts` 导出 `getModelHashId(url, rawSecret, model)`（小写 SHA-256 十六进制）；验证同输入稳定、换密钥/换模型/换地址均变化、空密钥按空串计算
- [ ] 1.3 新建 `src/entity/LlmModel.ts`：`@PrimaryColumn()` `modelHashId`、`providerCompleteApiUrl`、`model`、可空 `providerApiSecret`、可空 `friendlyName`；确认 TypeORM 生成的表名为 `llm_model`
- [ ] 1.4 修改 `src/entity/LlmModelUsageRecord.ts`：新增 `modelHashId` 列并加索引，保留现有三列与既有联合索引；确认类型定义可编译
- [ ] 1.5 新建 `src/entity/VLlmModelUsageRecord.ts`：以用量表为主表、显式列出用量列 + `LEFT JOIN llm_model` 取 `providerCompleteApiUrl/model/providerApiSecret/friendlyName`，不选旧三列；确认 `expression` 可在 SQLite 执行
- [ ] 1.6 在 `src/index.ts` 的 `entities` 数组注册 `LlmModel` 与 `VLlmModelUsageRecord`；运行 `pnpm --filter @geekgeekrun/sqlite-plugin build` 通过

## 2. 数据库迁移

- [ ] 2.1 新建迁移文件（时间戳晚于 `1766466476822`）：`CREATE TABLE IF NOT EXISTS llm_model`、按 `hasColumn` 判断后为 `llm_model_usage_record` 加可空 `modelHashId`、`CREATE INDEX IF NOT EXISTS idx_llm_model_usage_record_modelHashId`
- [ ] 2.2 在迁移内实现回填：读取旧用量行的 `id/providerCompleteApiUrl/model/providerApiSecret`，按 `getModelHashId` 去重后 `INSERT OR IGNORE` 登记 `llm_model`（密钥存 `maskApiSecret` 结果、`friendlyName` 为 `NULL`），再逐行 `UPDATE` 用量行的 `modelHashId` 与脱敏 `providerApiSecret`，只处理 `modelHashId IS NULL` 的行
- [ ] 2.3 在迁移内 `DROP VIEW IF EXISTS v_llm_model_usage_record` 后按 `VLlmModelUsageRecord.expression` 创建视图；确认视图列名无重复
- [ ] 2.4 在 `src/index.ts` 的 `migrations` 数组按时间戳顺序注册新迁移；运行 `pnpm --filter @geekgeekrun/sqlite-plugin build` 通过
- [ ] 2.5 用临时数据库验证：空库初始化后 `llm_model`、`modelHashId` 列、索引与视图均存在；插入含明文密钥与重复模型的旧样例行后再次初始化，断言 `llm_model` 行数等于去重组合数、所有用量行 `modelHashId` 非空、`providerApiSecret` 已非明文
- [ ] 2.6 验证迁移幂等：同一临时数据库连续初始化两次，断言行数与列不重复、不报错

## 3. 用量写入路径

- [ ] 3.1 改造 `src/handlers.ts` 的 `saveGptCompletionRequestRecord()`：对每条记录计算 `modelHashId`、把 `providerApiSecret` 换成 `maskApiSecret` 结果、按 `modelHashId` 去重后向 `llm_model` 执行 `INSERT OR IGNORE`（已有则跳过、不更新别名），再写入带 `modelHashId` 的用量记录
- [ ] 3.2 修改 `packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts`：把 `llmConfig.friendlyName`（可选）随记录传给 handler，并修正记录类型中无效的 `providerApiSecretMd5` 引用；确认 TypeScript 检查通过
- [ ] 3.3 在 `packages/geek-auto-start-chat-with-boss/default-config-file/llm.json` 模板补 `"friendlyName": ""`，确认首次运行复制出的配置含该字段且不影响既有请求参数
- [ ] 3.4 用临时数据库走一遍 handler：同一模型写两条用量，断言 `llm_model` 只有一行、两条用量 `modelHashId` 相同、库中查不到密钥原文

## 4. 读取路径与降级兼容

- [ ] 4.1 查询 `v_llm_model_usage_record`：断言返回 token/时间/错误字段与模型维度字段；构造 `modelHashId` 缺失的用量行，断言模型列返回 `NULL` 而不丢行
- [ ] 4.2 确认 handler 仍写入 `providerCompleteApiUrl`/`model`/脱敏 `providerApiSecret`，旧版本仅读这三列时不报错（可正常展示脱敏值）
- [ ] 4.3 全仓搜索 `LlmModelUsageRecord` 的读取点，确认没有绕过视图的实现；若有，改为查询 `VLlmModelUsageRecord`

## 5. 校验与收尾

- [ ] 5.1 运行 `openspec validate llm-usage-model-table --strict` 通过
- [ ] 5.2 在变更说明中记录「后续版本删除三列冗余字段」为独立变更，不在本次实现
