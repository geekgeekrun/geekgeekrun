## 1. 纯函数与模板

- [ ] 1.1 新增 `boss-config-migration.mjs`：版本判断（缺失/0/1/未来）、公司名单规范化、旧文件迁移、与共享配置回填组合；单测覆盖有效/缺失/损坏、共享值覆盖旧文件、未改入参。验证：`pnpm exec vitest run packages/geek-auto-start-chat-with-boss/boss-config-migration.test.mjs` 通过
- [ ] 1.2 `boss.json` 模板补 `expectCompanies: []` 与 `configVersion: 1`；从 `configFileNameList`、默认模板映射、daemon 白名单移除 `target-company-list.json`，删除仓库模板文件。验证：首启不再生成 target 文件；配置白名单测试通过

## 2. 运行时迁移

- [ ] 2.1 `runtime-file-utils.mjs`：新增 `readLegacyTargetCompanyListFile()`；迁移函数改为写 `boss.expectCompanies` 与 `configVersion`，不再写 target 文件；共享配置的 `expectCompanies` 也写 boss 字段。验证：迁移单测覆盖 target 备份不变、版本号写入、共享值优先
- [ ] 2.2 两个 worker 入口调用新版迁移函数；`index.mjs` 改为读 `boss.json.expectCompanies`。验证：相关单测/静态检查通过，源码中不再有 `readConfigFile('target-company-list.json')`

## 3. UI 读取与保存

- [ ] 3.1 `fetch-config-file-content`：版本 `<1` 时用旧公司名单回填返回的 `boss.expectCompanies`，再应用共享配置回填；不写盘、不再返回 target 文件条目。验证：`initPublicIpc.test.ts` 覆盖版本迁移回填、共享值覆盖、无旧文件保持原值
- [ ] 3.2 主配置页从 `boss.expectCompanies` 回显。验证：配置页 E2E 通过
- [ ] 3.3 保存处理器：先完成公司名单迁移并写版本号，再应用 payload 的 `expectCompanies`，最后处理共享配置标记；不再写 target 文件。验证：保存 E2E 断言 boss 字段与版本号、target 备份不变

## 4. 验收

- [ ] 4.1 `openspec validate merge-target-company-list-into-boss-config --strict` 通过
- [ ] 4.2 全量单测与覆盖率通过；配置页/催单页 E2E 通过
- [ ] 4.3 `pnpm verify`、类型棘轮通过
