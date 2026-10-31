## Context

见 `proposal.md`。当前 `target-company-list.json` 是首启种子文件，UI 通过 `fetch-config-file-content` 读取并在保存时写回；worker 在 `index.mjs` 启动时直读。共享配置退役迁移也会写这个文件。`boss.json` 没有版本字段，无法判断配置结构是否已迁移。

## Goals / Non-Goals

**Goals:**

- 公司名单只有一个活动来源：`boss.json.expectCompanies`。
- `boss.json.configVersion` 可判断迁移是否完成，并为后续格式变化留出递增位。
- 旧 `target-company-list.json` 保留为备份，不删除、不再写。
- UI 与脚本的读取/写入链路一致。

**Non-Goals:**

- 不删除旧文件；不提供降级兼容（旧版本会继续读备份文件，可能看到迁移前名单）。
- 不改 `sample-company-list.json`（仍是前端只读预设）。
- 不改变公司名单匹配语义。

## Decisions

### D1 · 版本字段与迁移判定

`boss.json.configVersion` 为整数，当前版本 `1`。判定：

- 缺失、非整数或 `< 1` → 需要公司名单迁移；
- `>= 1` → 已迁移，不再用旧文件覆盖 `boss.expectCompanies`。

迁移完成后写入 `configVersion: 1`。未来 `boss.json` 结构变化时新增迁移步骤并递增常量 `CURRENT_BOSS_CONFIG_VERSION`；迁移按版本顺序执行，幂等。

### D2 · 公司名单迁移语义

- 旧文件有效时，以旧文件为准写入 `boss.json.expectCompanies`（这是迁移前运行时实际读取的来源）。
- 旧文件缺失时，保留 `boss.expectCompanies` 已有值；没有则写空数组。
- 旧文件损坏时，按缺失处理（保留已有值/空数组），记录日志；旧文件仍保留供人工恢复。
- 迁移成功后写入 `configVersion: 1`。
- 若共享配置退役迁移同时存在且 `expectCompanies` 组为真，顺序必须是：先公司名单文件迁移，再应用共享值——共享值覆盖旧文件，保持迁移前“勾选共享配置时以共享值为准”的语义。

### D3 · UI 读取/保存

- `fetch-config-file-content` 返回前：
  1. 若 `configVersion < 1`，用旧公司名单填充返回的 `boss.expectCompanies`；
  2. 再应用共享配置退役回填（可能覆盖公司名单）。
  只读，不写盘；版本号与共享开关保留，作为保存时完成迁移的标记。
- 保存处理器：
  1. 若 `configVersion < 1`，完成公司名单迁移并写 `configVersion: 1`；
  2. 若 payload 带 `expectCompanies`，用表单值覆盖（主配置页）；
  3. 若带共享配置完成标记，删除 `fieldsForUseCommonConfig`；
  4. 只写 `boss.json`，不再写 `target-company-list.json`。
- 主配置页从 `boss.expectCompanies` 回显，不再读 target 文件。

### D4 · 脚本读取

worker 入口在读取配置前调用迁移函数；随后 `index.mjs` 只读 `boss.json.expectCompanies`。催单流程不读公司名单，无需改读取逻辑。

### D5 · 文件清单与备份

- 从 `configFileNameList`、默认模板映射、daemon 白名单移除 `target-company-list.json`，删除仓库模板文件。
- 旧用户磁盘上的文件 MUST NOT 被删除或覆盖；迁移只在需要时读取。
- 新安装不再生成该文件。
- 备份读取使用独立的 `readLegacyTargetCompanyListFile()`，不经过 `readConfigFile`（后者在文件损坏时会删除重建）。

### D6 · 纯函数与测试

新增 `boss-config-migration.mjs`：版本判断、公司名单规范化、目标迁移、与共享配置合并。运行时文件迁移与 UI 主进程共用，避免两处逻辑漂移。测试覆盖：

- 版本缺失/0/1/未来版本；
- 旧文件有效/缺失/损坏；
- 共享配置 `expectCompanies` 覆盖旧文件；
- UI 回填不写盘、保存后写 `boss.expectCompanies` 与版本号；
- worker 迁移后 target 文件保持不变。

## Risks / Trade-offs

- **降级到旧版本**：旧版本仍读 `target-company-list.json`，会看到迁移前名单。缓解：备份文件保留；升级说明提示降级限制。
- **旧文件损坏**：按空名单迁移并保留文件，可能丢失筛选；日志明确提示。旧实现也会把损坏文件重置为空模板，行为一致。
- **版本号被手工改大**：迁移会被跳过。缓解：只信任整数且 `>=1`；文档说明该字段由程序维护。
- **UI 与 worker 并发保存**：两者都是整份 `boss.json` 写入；迁移幂等、值一致。UI 保存以表单为准，worker 迁移后 UI 再保存仍写入表单值。
