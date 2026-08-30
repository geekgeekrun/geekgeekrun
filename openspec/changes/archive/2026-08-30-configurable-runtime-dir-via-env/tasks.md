## 1. 单一解析入口

- [x] 1.1 新增 `packages/utils/runtime-dir.mjs`，导出 `RUNTIME_DIR_ENV_KEY = 'GEEKGEEKRUN_HOME'`、`getRuntimeFolderPath()`（读 env → trim 非空则展开 `~/` 并 `path.resolve` 为绝对路径；否则回退 `path.join(os.homedir(), '.geekgeekrun')`）。**模块无 import 期副作用**。
- [x] 1.2 同文件导出 `normalizeRuntimeDirEnv()`：解析绝对路径 → 写回 `process.env[RUNTIME_DIR_ENV_KEY]` → 返回该路径。
- [x] 1.3 补单测 `packages/utils/__tests__/runtime-dir.test.mjs`：env 未设→默认路径；空白视同未设；绝对/相对/`~` 前缀→归一为绝对；归一化写回 env 幂等（隔离 `process.env` 与 `os.homedir`）。

## 2. 进程根归一化（保证子进程继承）

- [x] 2.1 新增 `packages/ui/src/main/utils/bootstrap-runtime-dir.ts`（副作用模块：调用 `normalizeRuntimeDirEnv()`），并在 `packages/ui/src/main/index.ts` 作为**首个 import**引入（先于 `overrideConsole` 及其它 import）。
- [x] 2.2 `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs`：在 `spawn` `main.mjs` **之前**先 `normalizeRuntimeDirEnv()`。
- [x] 2.3 复核 `pm/daemon.js:259-261`、`daemon-main.mjs:25`、`run-common.ts:36` 三处 spawn 均 `{ ...process.env }`，子进程可拿到 `GEEKGEEKRUN_HOME`（现状已满足，无需改动）。

## 3. 消费点改造（移除 6 处硬编码）

- [x] 3.1 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs`：`runtimeFolderPath = getRuntimeFolderPath()`，`config/`、`storage/`、`ensure*`、迁移逻辑不变。
- [x] 3.2 `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs`：改用 `getRuntimeFolderPath()`，保留 `chrome-extensions/` 的 `mkdir` 副作用。
- [x] 3.3 `packages/ui/src/main/constant.ts`：`cacheDir = path.join(getRuntimeFolderPath(), 'cache')`。
- [x] 3.4 `packages/ui/src/main/utils/overrideConsole.ts`：`log/` 根改用 `getRuntimeFolderPath()`。
- [x] 3.5 `packages/ui/src/main/features/first-launch-notice-window.ts`：flag 路径基于 `getRuntimeFolderPath()`。
- [x] 3.6 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts`：`runtimeFolderPath = getRuntimeFolderPath()`。

## 4. 验证

- [x] 4.1 默认（未设 env）：模块级验证 `getRuntimeFolderPath()` 回退 `~/.geekgeekrun`，与旧行为逐字节一致。
- [x] 4.2 设 `GEEKGEEKRUN_HOME=<临时目录>`：导入真实消费方 `runtime-file-utils.mjs`，确认 `configFolderPath`/`storageFilePath`/`getPublicDbFilePath()` 与 `ensureConfigFileExist`/`ensureStorageFileExist` 全部落在该临时目录、真实 `~/.geekgeekrun` 不被读写。
- [x] 4.3 子进程继承：经代码核对，三处 spawn 透传 `process.env` + 入口 `normalizeRuntimeDirEnv()` 写回绝对路径，子进程解析同一目录（结构性保证）。
- [x] 4.4 相对路径/`~` 前缀：`normalizeRuntimeDirEnv()` 在入口归一为绝对路径写回 env，子进程无论 cwd 均得同一绝对路径（单测覆盖）。
- [x] 4.5 `pnpm test:unit` 全绿 + 完整 `electron-vite` 构建/打包：**2026-08-30 Windows 实机验证完成**——`runtime-dir.test.mjs` 7/7 绿；`pnpm test:unit` 97/98 files 绿（唯一失败是 P2 已知的 singleton.integration 全量并发资源竞争，与本变更无关）；`build:unpack` 打包成功；`test:e2e` 46/46 通过（daemon-lifecycle 3 条子进程继承链端到端确认、完整 Electron 应用在 GEEKGEEKRUN_HOME 下可正常启动运行）。

## 验证记录

- 解析器单测逻辑经 Node 冒烟脚本全通过（默认/空白/绝对/相对/`~`/归一化幂等）。
- **2026-08-30 补跑**：Vitest 单测 `packages/utils/__tests__/runtime-dir.test.mjs` **7/7 全绿**（默认路径、空白视同未设、绝对/相对/`~` 归一化、归一化写回 env 幂等）。
- 消费方 `runtime-file-utils.mjs` 在 `GEEKGEEKRUN_HOME=<temp>` 下把配置/存储/DB 全部写入该目录，未触碰真实用户目录。
- UI 主进程 TS（`typecheck:node`）改动前后错误数一致（147=147），`@geekgeekrun/utils/runtime-dir.mjs` 导入与 bootstrap 均无解析/类型错误。
- **2026-08-30 补跑**：`pnpm --filter geekgeekrun-ui build:unpack` 打包成功；`pnpm test:e2e` **46/46 全过**——daemon-lifecycle 3 条（守护进程自己走 / 首启协议 / owner 消失）、auto-start-chat、run-stop-lifecycle 等涵盖子进程继承、运行时目录隔离的端到端路径全部成立。
