## Why

上一版把共享配置退役迁移放在 `runtime-file-utils.mjs` 的模块加载期。它虽然能保证运行时读到合并值，但太隐式：UI 一启动文件就被改写，用户看不到“回填 → 确认保存”的过程；脚本侧也无法明确表达“启动前检查并迁移”。用户期望迁移由两个可观察的入口完成，而不是模块 import 的副作用。

## What Changes

- **BREAKING（内部行为）**：`runtime-file-utils.mjs` 不再在 import 时自动迁移；迁移函数改为显式导出。
- **UI 路径**：`fetch-config-file-content` 在返回配置前，按 `fieldsForUseCommonConfig` 把共享值解析进 `boss.json` 与 `target-company-list.json` 的返回结果（只读回填，不写盘）；主配置页保存时带“完成迁移”标记，主进程保存处理器据此删除 `fieldsForUseCommonConfig`，由表单值完成落盘。
- **脚本路径**：自动开聊 worker 与已读不回催单 worker 在读取任何配置之前调用一次迁移函数；没有开关时是 no-op，有开关时按原有规则合并并删除开关。
- 合并规则、写入顺序、共享文件缺失/损坏处理、幂等语义保持不变；仅调整触发时机与 UI 可观察性。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `configuration`: 「共享配置退役时的一次性合并迁移」的触发方式从「模块加载期自动执行」改为「UI 回填/保存」与「worker 启动」两条显式路径。

## Impact

- `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs`：移除顶层自动调用，抽出安全的共享文件读取函数。
- 新增纯函数模块 `common-job-condition-migration.mjs`：字段组映射与合并计算，供主进程与运行时共用。
- `packages/ui/src/main/utils/initPublicIpc.ts`：`fetch-config-file-content` 返回前应用只读回填。
- `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`：保存时识别迁移完成标记并删除开关。
- `packages/ui/src/renderer/.../GeekAutoStartChatWithBoss/index.vue`：加载时记录是否有遗留开关，两个保存入口都带上完成标记。
- 两个 worker 入口（自动开聊、已读不回催单）启动时显式调用迁移。
- 单测：迁移函数改为显式调用；新增纯函数合并测试、`fetch-config-file-content` 回填测试、UI 保存落盘 E2E。
