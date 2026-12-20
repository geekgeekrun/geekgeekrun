## 1. 纯函数与运行时迁移

- [x] 1.1 新增 `common-job-condition-migration.mjs`：字段组映射、开关解析、公司名单规范化、只读合并；单测覆盖全部/部分字段组、共享文件缺失、未改入参。验证：`common-job-condition-migration.test.mjs` 6 条用例通过
- [x] 1.2 `runtime-file-utils.mjs` 移除顶层自动迁移，改用纯函数；导出 `readLegacyCommonConfigFile`（共享文件损坏时不删除文件）。验证：模块加载不再写盘的单测通过
- [x] 1.3 重写迁移单测为显式调用：全部/部分、缺失/损坏、幂等、写 boss 失败重试。验证：迁移用例在映射改错时能红（上一轮已验证），模块加载 no-op 新增断言

## 2. UI 回填与保存

- [x] 2.1 `fetch-config-file-content` 在返回前应用共享值回填，保留开关作为待迁移标记；不写盘。验证：`initPublicIpc.test.ts` 新增回填、无开关不读取共享文件、共享文件缺失保持原值三组用例
- [x] 2.2 主配置页加载时记录 `pendingCommonConfigMigration`；两个保存入口在 payload 带 `__completeCommonConfigMigration`。验证：`pnpm --filter geekgeekrun-ui build` 通过
- [x] 2.3 保存处理器收到标记时删除 `fieldsForUseCommonConfig`；不带标记的保存（催单页）不删除。验证：`common-config-migration.test.ts` 覆盖带标记/无标记/非 true/开关不存在四种情况
- [x] 2.4 新增配置页 E2E：旧开关 + 共享文件 → 打开后表单回填共享值且磁盘未变 → 保存后 boss.json / target-company-list.json 为合并值且开关消失。验证：E2E 通过

## 3. worker 启动迁移

- [x] 3.1 自动开聊 worker 入口在读取配置前调用迁移函数。验证：入口源码在 `readConfigFile` 之前调用；迁移函数单测通过
- [x] 3.2 已读不回催单 worker 入口在读取配置前调用迁移函数。验证：入口源码在 `readConfigFile` 之前调用；迁移函数单测通过

## 4. 验收

- [x] 4.1 `openspec validate adjust-common-config-migration-timing --strict` 通过
- [x] 4.2 全量单测与覆盖率通过，E2E 配置页/催单页通过。结果：171 文件 / 1661 用例全绿，行覆盖率 83.53%；E2E 25 条通过
- [x] 4.3 `pnpm verify`、类型棘轮通过。结果：521 个内部引用可解析，worker 依赖干净，类型错误 114/114
