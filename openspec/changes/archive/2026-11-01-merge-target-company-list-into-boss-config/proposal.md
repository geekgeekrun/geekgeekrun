## Why

期望投递公司目前存在独立文件 `target-company-list.json` 中，而其他筛选条件都在 `boss.json`。这带来两个问题：同一类配置要维护两套读写路径（UI、worker、daemon 白名单、模板）；`boss.json` 没有版本号，无法判断一份旧配置是否已经完成结构迁移。本次把公司名单并入 `boss.json`，并给 `boss.json` 增加可递增的配置版本号。

## What Changes

- **BREAKING**：`target-company-list.json` 不再是活动配置。期望公司名单的读取与写入统一为 `boss.json.expectCompanies`（字符串数组）。
- **BREAKING**：`boss.json` 新增 `configVersion: 1`。旧配置完成公司名单迁移后才写入该版本号；未来 `boss.json` 结构变化时递增。
- 升级迁移：
  - UI 读取配置时，若 `configVersion < 1`，用旧 `target-company-list.json` 回填返回的 `boss.expectCompanies`（只读）；主配置页保存时由保存处理器完成迁移并写入版本号。
  - worker 启动时在读取配置前完成迁移：把旧公司名单写入 `boss.expectCompanies`，成功后写入 `configVersion: 1`。
  - 共享配置退役迁移中的 `expectCompanies` 字段组改为写入 `boss.expectCompanies`，不再写 `target-company-list.json`。
- 旧 `target-company-list.json` MUST 保留在磁盘上作为备份，本次不删除、不再由程序写入；后续版本再删除。
- 从配置文件清单、默认模板、daemon 白名单与 UI 返回结果中移除 `target-company-list.json`；新安装不再生成该文件。
- `boss.json` 模板补 `expectCompanies: []` 与 `configVersion: 1`。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `configuration`: 公司名单从独立文件并入 `boss.json.expectCompanies`；新增 `boss.json.configVersion` 及版本迁移要求；首次初始化、主配置字段、共享配置退役迁移的相应表述同步修改。

## Impact

- `runtime-file-utils.mjs`：移除 target 模板/文件清单；新增安全的旧公司名单读取；迁移函数改为写 `boss.expectCompanies` 与 `configVersion`。
- 新增纯函数模块 `boss-config-migration.mjs`：版本判断、目标公司名单迁移、与共享配置回填的组合逻辑。
- worker：`index.mjs` 改为读 `boss.json.expectCompanies`；两个 worker 入口调用新版迁移函数。
- UI 主进程：`fetch-config-file-content` 回填版本迁移与共享配置；保存处理器先完成版本迁移、写入 `boss.expectCompanies`、不再写 target 文件。
- UI 渲染层：主配置页从 `boss.expectCompanies` 回显。
- daemon：`ALLOWED_CONFIG_FILES` 移除 `target-company-list.json`。
- 模板/文档/E2E/单测同步更新；旧用户文件保留。
