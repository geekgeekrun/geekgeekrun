## Context

见 `proposal.md`。`configVersion` 现在由 `applyTargetCompanyListMigration()` 写入，导致只完成公司名单迁移、但 `fieldsForUseCommonConfig` 仍在时也会变成 `1`。这是错误的完成信号。

## Goals / Non-Goals

**Goals:**

- 缺失版本统一按 `0`。
- 版本 `1` 只在公司名单与共享配置两件事都处理完后写入。
- UI 与 worker 使用同一判定。

**Non-Goals:**

- 不改变公司名单迁移的值语义（旧文件优先、缺失/损坏保留现有值）。
- 不改变共享配置合并规则。

## Decisions

### D1 · 拆分“迁移步骤”和“版本完成”

- `applyTargetCompanyListMigration()`：只写 `expectCompanies`，不写 `configVersion`。
- `finalizeBossConfigVersion()`：仅当 `boss.json` 不存在 `fieldsForUseCommonConfig` 时写入 `CURRENT_BOSS_CONFIG_VERSION`；已有更高版本保持不变。
- `applyBossConfigMigrations()`（worker）：公司名单迁移 → 共享配置合并 → 删除开关 → `finalizeBossConfigVersion()` → 写盘。

### D2 · UI 保存的版本判定

保存处理器顺序：

1. 若版本 `< 1`，完成公司名单迁移（不写版本）；
2. 应用 payload（主配置页的 `expectCompanies` 等）；
3. 若带共享配置完成标记，删除 `fieldsForUseCommonConfig`；
4. 调用 `finalizeBossConfigVersion()`；
5. 写 `boss.json`。

催单页保存不带共享配置完成标记，若开关仍在，第 4 步不会写版本，`configVersion` 保持 `0`。等主配置页保存或 worker 启动处理开关后才变成 `1`。

### D3 · 缺失值语义

`getBossConfigVersion()` 对缺失、非整数、`<1` 一律返回 `0`；现有实现已如此，本次在 spec 与测试中显式锁定。

## Risks / Trade-offs

- **催单页保存后版本仍为 0**：这是预期——它没有处理筛选字段，不能代表全部迁移完成。下一次主配置页保存或 worker 启动会完成并写 `1`。
- **worker 在共享文件缺失时也写版本 1**：共享开关会按既有规则移除（无值可合并），视为该迁移已处理；共享文件保留供人工恢复。
- **版本号被手工改大**：仍会跳过迁移；版本字段由程序维护。
