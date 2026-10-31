## 1. 纯函数拆分

- [x] 1.1 `applyTargetCompanyListMigration` 不再写 `configVersion`；新增 `finalizeBossConfigVersion`，仅在没有 `fieldsForUseCommonConfig` 时写当前版本。单测覆盖缺失/0/1/更高版本、开关残留不写版本。验证：`boss-config-migration.test.mjs` 通过
- [x] 1.2 `applyBossConfigMigrations` 在移除开关后调用版本完成函数。验证：worker 迁移单测写版本、开关残留场景不提前写版本

## 2. UI 与运行时

- [x] 2.1 保存处理器在应用 payload 与共享配置标记后调用版本完成函数；催单页保存不写版本。验证：保存 helper 单测与催单页 E2E 通过
- [x] 2.2 `runtime-file-utils.migrateBossConfigFile` 沿用完整迁移并写版本；确认没有开关时不再重复写盘。验证：迁移单测通过

## 3. 验收

- [x] 3.1 `openspec validate gate-boss-config-version-on-all-migrations --strict` 通过
- [x] 3.2 全量单测与覆盖率通过；配置页/催单页 E2E 通过。结果：172 文件 / 1686 用例全绿，行覆盖率 83.59%
- [x] 3.3 `pnpm verify`、类型棘轮通过。结果：523 个内部引用可解析，worker 依赖干净，类型错误 114/114
