## Context

见 `proposal.md`。上一版迁移是 `runtime-file-utils.mjs` 顶层的副作用：UI 主进程 import 即迁移，worker import 即迁移。它满足“运行前完成”，但 UI 看不到回填过程，脚本侧也没有可读的启动检查点。

## Goals / Non-Goals

**Goals:**

- 迁移只由两个明确入口触发：UI 读取/保存、worker 启动。
- UI 打开旧配置时能看到“原本生效”的共享值；不保存就不改盘。
- worker 启动时在任何配置读取之前完成迁移。
- 合并规则与上一版完全一致。

**Non-Goals:**

- 不改变共享文件保留策略、字段映射或写入顺序。
- 不在 daemon 或 MCP 进程里迁移；它们不读取筛选配置。

## Decisions

### D1 · 纯函数抽出到 `common-job-condition-migration.mjs`

字段组映射与合并计算放在无 Node 依赖的模块里，供：

- `runtime-file-utils.mjs` 的文件迁移；
- UI 主进程 `fetch-config-file-content` 的只读回填。

避免 UI 复制一份映射。函数不修改入参；共享文件缺失时返回“未应用”，调用方据此不清空私有值。

### D2 · UI 回填放在 `fetch-config-file-content`

该 IPC 是主配置页与催单页读取配置的统一入口。返回前对 `boss.json` 应用共享值、对 `target-company-list.json` 应用共享公司名单，并**保留** `fieldsForUseCommonConfig` 作为“仍有遗留迁移”的标记。磁盘文件不动。

不放在渲染层：渲染层不应自己解析公共配置；放在主进程还能让催单页的只读展示也得到正确值。

### D3 · 保存完成迁移由显式标记触发

主配置页加载时若返回的 `boss.json` 仍有 `fieldsForUseCommonConfig`，记录 `pendingCommonConfigMigration`；两个保存入口（仅保存、保存并开始）在 payload 里带 `__completeCommonConfigMigration: true`。

保存处理器只在收到该标记时删除 `boss.json.fieldsForUseCommonConfig`。不能无条件删除：催单页也会调用同一个保存 IPC，但它不提交筛选字段，无条件删除会丢掉迁移值。

### D4 · worker 入口显式调用迁移

`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts` 与 `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` 在模块常量读取配置之前调用 `migrateRetiredCommonJobConditionConfig()`。自动开聊入口是动态 import 主脚本的，因此调用必须放在入口而不是主脚本内部。

`runtime-file-utils.mjs` 顶层不再调用迁移，避免 UI import 时抢先改写文件。

### D5 · 失败语义

- UI 回填只读，共享文件损坏不会删文件（用安全的 `readLegacyCommonConfigFile`，不经过会自愈删除的 `readConfigFile`）。
- 脚本迁移写盘失败直接抛错，任务启动失败；不静默使用未合并的值。
- 共享文件缺失/损坏时，脚本迁移仍删除开关、保留私有值。

## Risks / Trade-offs

- **UI 保存前 worker 先启动**：worker 会完成迁移；UI 随后的保存看到开关已消失，正常写入表单值。
- **用户只打开 UI 不保存**：文件保持不变；下次 worker 启动或再次保存时迁移。这是“惰性迁移”的预期代价。
- **催单页保存误删开关**：通过显式完成标记避免；测试覆盖不带标记的保存不删除开关。
- **回填值被用户改动后保存**：以用户表单值为准，符合“保存即迁移”的语义。

## Migration Plan

1. 发布后 UI 读取旧配置 → 表单显示共享值，磁盘不变。
2. 用户保存 → 合并值落盘、开关删除。
3. 未保存就运行脚本 → worker 启动时迁移。
4. 回滚：合并后的值仍是普通私有配置，旧版本可读；共享文件保留。
