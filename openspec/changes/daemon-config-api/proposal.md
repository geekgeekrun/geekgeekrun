## Why

蓝图 P4 说"数据面搬到 HTTP"——但实际上只有 **records**（运行记录）和 **tasks** 走了 daemon HTTP。
**配置文件**（`boss.json`, `llm.json`, `common-job-condition-config.json`, `resumes.json`）仍然由 UI 主进程
通过 `runtime-file-utils.mjs` 直接读写 JSON 文件，完全绕过 daemon。

后果：
1. daemon 无法观察配置变更——worker 重启或新 worker 启动时，可能读到不一致的配置（UI 写了一半就崩溃、或 daemon 缓存了旧值）
2. 定时任务调度（下一个 change）需要读写 schedules.json——如果 UI 直接碰文件而 daemon 也直接碰文件，两边的写锁、原子性都没保障
3. 渲染层本来就不该有**任何**文件系统访问权限——现在 Electron IPC 桥让它间接拿到了
4. 和已完成的 records/tasks 数据面方向相反：records 走 HTTP，config 却走文件系统

**原则**：daemon 是唯一的 runtime 目录打开方。UI/worker/MCP 一律经 daemon HTTP 读写。

## What Changes

daemon 新增 `ConfigController` + `ConfigService`，把 runtime/config/*.json 收敛成 REST 端点。
UI 侧的 IPC handler（`read-storage-file` / `write-storage-file` / `readConfigFile` / `writeConfigFile`）
改成调 daemon HTTP 端点。

daemon 侧改动：
- 新建 `packages/daemon/src/config/config.service.ts` —— 带文件锁的 JSON 读写
- 新建 `packages/daemon/src/config/config.controller.ts` —— REST 端点
- 写操作后广播 `config.updated` WS 事件，UI/worker 可订阅热更新

UI 侧改动：
- `initPublicIpc.ts` 里的 `readConfigFile` / `writeConfigFile` 从文件系统 → daemon HTTP
- `commonJobConditionConfigWindow.ts` / `resumeEditor/ipc.ts` / `readNoReplyReminderLlmMock/ipc.ts` —— 不改调用方，改 mock 底层实现
- 渲染层 preload 注入 `daemon.config.read(name)` / `daemon.config.write(name, data)` 包装

### 不做的事

- **不迁移配置文件格式**——JSON 保持原样，daemon 只是中间层
- **不做 schema 校验**——保持 write-through，UI 写什么就存什么（和现状一致）
- **不解决配置变更的热加载**——先收敛写入通路，热更新作为配套（广播 config.updated 事件，UI 监听即可）

## Capabilities

### New Capabilities
- `config.controller`：daemon 统一配置读写入口
- `config.updated` WS 事件：配置变更广播

### Modified Capabilities
- UI `readConfigFile` / `writeConfigFile` IPC handler 底层实现（文件系统 → daemon HTTP）

## Impact

```
新增：
  packages/daemon/src/config/config.service.ts
  packages/daemon/src/config/config.controller.ts
  packages/daemon/src/config/config.service.test.ts

修改：
  packages/daemon/src/app.module.ts          (注册 ConfigController)
  packages/ui/src/main/utils/initPublicIpc.ts   (IPC handler 改 HTTP)
  packages/ui/src/preload/index.ts               (注入 daemon.config API)

依赖：
  无新依赖
  daemon 已有 @nestjs/common + @nestjs/core + ws + express，ConfigController 复用现有栈
```
