## 1. 纯函数与运行时迁移

- [ ] 1.1 新增 `common-job-condition-migration.mjs`：字段组映射、开关解析、公司名单规范化、只读合并；单测覆盖全部/部分字段组、共享文件缺失、未改入参。验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/common-job-condition-migration.test.mjs` 通过
- [ ] 1.2 `runtime-file-utils.mjs` 移除顶层自动迁移，改用纯函数；导出 `readLegacyCommonConfigFile`（共享文件损坏时不删除文件）。验证：模块加载不再写盘的单测通过
- [ ] 1.3 重写迁移单测为显式调用：全部/部分、缺失/损坏、幂等、写 boss 失败重试。验证：迁移用例在映射改错时能红

## 2. UI 回填与保存

- [ ] 2.1 `fetch-config-file-content` 在返回前应用共享值回填，保留开关作为待迁移标记；不写盘。验证：`initPublicIpc.test.ts` 新增回填、无开关不读取共享文件、共享文件缺失保持原值三组用例
- [ ] 2.2 主配置页加载时记录 `pendingCommonConfigMigration`；两个保存入口在 payload 带 `__completeCommonConfigMigration`。验证：`pnpm --filter geekgeekrun-ui build` 通过
- [ ] 2.3 保存处理器收到标记时删除 `fieldsForUseCommonConfig`；不带标记的保存（催单页）不删除。验证：handler 单测或 E2E 断言通过
- [ ] 2.4 新增配置页 E2E：旧开关 + 共享文件 → 打开后表单回填共享值且磁盘未变 → 保存后 boss.json / target-company-list.json 为合并值且开关消失。验证：`auto-chat-config.spec.ts` 通过

## 3. worker 启动迁移

- [ ] 3.1 自动开聊 worker 入口在读取配置前调用迁移函数。验证：入口源码检查 + 迁移函数单测
- [ ] 3.2 已读不回催单 worker 入口在读取配置前调用迁移函数。验证：入口源码检查 + 迁移函数单测

## 4. 验收

- [ ] 4.1 `openspec validate adjust-common-config-migration-timing --strict` 通过
- [ ] 4.2 全量单测与覆盖率通过，E2E 配置页/催单页通过
- [ ] 4.3 `pnpm verify`、类型棘轮通过
