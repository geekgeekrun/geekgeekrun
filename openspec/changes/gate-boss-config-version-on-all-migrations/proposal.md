## Why

`configVersion` 的语义应是「这份 `boss.json` 已完成全部结构迁移」的完成标记，而不是「公司名单文件迁移完成」的标记。当前实现里，公司名单迁移步骤会直接写 `configVersion: 1`：如果配置同时还残留 `fieldsForUseCommonConfig`（例如从催单页保存，或共享文件尚未处理），版本号会提前变成 1，后续看到版本号就误判为全部迁移完成。

## What Changes

- 明确 `configVersion` 缺失、非整数或小于 `1` 时按 `0` 处理。
- 公司名单迁移步骤只负责写 `boss.expectCompanies`，**不再单独写版本号**。
- 只有同时满足以下条件才写 `configVersion: 1`：
  - 公司名单已迁移到 `boss.expectCompanies`；
  - `fieldsForUseCommonConfig` 已被处理并移除（没有残留的共享配置开关）。
- UI 保存：完成公司名单迁移、应用表单值、处理共享配置标记后，若已无开关才写版本号；催单页等未处理开关的保存保持版本 `0`。
- worker 启动：一次完成公司名单迁移与共享配置退役合并（移除开关），之后写 `configVersion: 1`。
- 未来版本仍按 `CURRENT_BOSS_CONFIG_VERSION` 递增；只有全部步骤完成才写入目标版本。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `configuration`: 修改「boss.json 配置版本与公司名单合并迁移」中版本号的写入时机与缺失值语义。

## Impact

- `boss-config-migration.mjs`：公司名单迁移不再写版本；新增独立的版本完成函数。
- `runtime-file-utils.mjs`：worker 迁移在移除共享开关后写入版本号。
- `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`：保存处理器在所有迁移完成且无开关时写版本号。
- 单测覆盖缺失版本按 0、开关残留时不写版本、worker 完成后写版本。
