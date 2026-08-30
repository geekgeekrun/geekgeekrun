## Why

运行时目录当前**硬编码**为 `path.join(os.homedir(), '.geekgeekrun')`，散落在至少 6 处各自独立计算（`runtime-file-utils.mjs`、`launch-bosszhipin.../utils.mjs`、UI 的 `constant.ts` / `overrideConsole.ts` / `first-launch-notice-window.ts` / `browser-history.ts`），**没有任何 env 覆盖开关**（见 `add-testing-infrastructure/design.md` 与 `KNOWN-ISSUES` 背景）。带来的问题：

- 无法把配置/存储/缓存/日志/数据库指向自定义位置（多账号并行、便携部署、CI/E2E 隔离都受限）。目前 E2E 只能靠劫持 `HOME`/`USERPROFILE` 间接改 `os.homedir()`，既笨重又有副作用。
- 主进程会 `spawn` 守护、worker、登录等**子进程**；一旦允许自定义目录，必须保证子进程解析到**与父进程一致**的目录，否则配置读写会分裂到两个位置。

## What Changes

- 新增**单一解析入口** `@geekgeekrun/utils/runtime-dir.mjs`：`getRuntimeFolderPath()` 优先读环境变量 `GEEKGEEKRUN_HOME`（设置且非空 → 解析为绝对路径），否则回退 `os.homedir()/.geekgeekrun`。**默认行为与今日逐字节一致**，老用户无感。
- 提供 `normalizeRuntimeDirEnv()`：在进程入口解析一次并把**绝对路径**写回 `process.env.GEEKGEEKRUN_HOME`。因所有 `spawn` 点已 `{ ...process.env }` 透传（`pm/daemon.js`、`daemon-main.mjs`、`run-common.ts`），子进程即自动继承同一目录。
- 把 6 处硬编码改为经该入口取值；不改变默认目录结构（`config/`、`storage/`、`cache/`、`log/`、`chrome-extensions/`）。
- 环境变量命名沿用现有 `GEEKGEEKRUN_*` 家族（如 `GEEKGEEKRUN_ENABLE_LOG_TO_FILE`）。

## Capabilities

### New Capabilities
（无——不新增能力，强化既有 `configuration` 能力的运行时目录解析。）

### Modified Capabilities
- `configuration`: 运行时根目录解析从「硬编码 `os.homedir()/.geekgeekrun`」改为「经 `getRuntimeFolderPath()` 单一入口、可由 `GEEKGEEKRUN_HOME` 覆盖」，并新增「子进程继承同一运行时目录」的要求。

## Impact

- **新增**：`packages/utils/runtime-dir.mjs`（纯函数解析 + env 归一化，无 import 期副作用）。
- **修改**：6 处路径计算改用统一入口；2 个真正的进程根入口（UI 主进程 `packages/ui/src/main/index.ts`、CLI 守护 `daemon-main.mjs`）在最早时机调用 `normalizeRuntimeDirEnv()`。
- **不影响**：默认安装（未设 `GEEKGEEKRUN_HOME`）的目录布局、模板初始化、读写与自愈行为；`desktop-app` 的日志、`session-login` 的扩展目录仍以运行时根为基准，其**默认值**不变，故不改其规范文本。
- **风险**：`runtime-file-utils.mjs` / `launch-bosszhipin.../utils.mjs` 有**模块加载期副作用**（建目录、一次性迁移）。归一化必须在这些模块被 import 之前完成——见 `design.md` 的入口顺序方案。
- **后续**：E2E 可改用 `GEEKGEEKRUN_HOME` 指向临时目录，替代劫持 `HOME`/`USERPROFILE`（可另起变更）。
