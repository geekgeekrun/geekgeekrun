## 1. 单一解析入口

- [ ] 1.1 新增 `packages/utils/runtime-dir.mjs`，导出 `RUNTIME_DIR_ENV_KEY = 'GEEKGEEKRUN_HOME'`、`getRuntimeFolderPath()`（读 env → trim 非空则展开 `~/` 并 `path.resolve` 为绝对路径；否则回退 `path.join(os.homedir(), '.geekgeekrun')`）。**模块无 import 期副作用**。
- [ ] 1.2 同文件导出 `normalizeRuntimeDirEnv()`：解析绝对路径 → 写回 `process.env[RUNTIME_DIR_ENV_KEY]` → 返回该路径。
- [ ] 1.3 补单测：env 未设→默认路径；env 设绝对路径/相对路径/`~` 前缀→归一为绝对；归一化写回 env 幂等（node 环境，隔离 `process.env` 与 `os.homedir`）。

## 2. 进程根归一化（保证子进程继承）

- [ ] 2.1 新增 `packages/ui/src/main/utils/bootstrap-runtime-dir.ts`（副作用模块：调用 `normalizeRuntimeDirEnv()`），并在 `packages/ui/src/main/index.ts` 作为**首个 import**引入（先于 `overrideConsole` 及其它 import）。
- [ ] 2.2 `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs`：在 `spawn` `main.mjs` **之前**、且早于任何带副作用模块，先 `normalizeRuntimeDirEnv()`。
- [ ] 2.3 复核 `pm/daemon.js`（`startWorker` env 透传）、`daemon-main.mjs`、`run-common.ts` 三处 spawn 均 `{ ...process.env }`，确认子进程能拿到 `GEEKGEEKRUN_HOME`（现状已满足，仅核对不回退）。

## 3. 消费点改造（移除 6 处硬编码）

- [ ] 3.1 `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:24`：`runtimeFolderPath = getRuntimeFolderPath()`，`config/`、`storage/`、`ensure*`、迁移逻辑不变。
- [ ] 3.2 `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:9`：改用 `getRuntimeFolderPath()`，保留 `chrome-extensions/` 的 `mkdir` 副作用。
- [ ] 3.3 `packages/ui/src/main/constant.ts:4`：`cacheDir = path.join(getRuntimeFolderPath(), 'cache')`。
- [ ] 3.4 `packages/ui/src/main/utils/overrideConsole.ts:11`：`log/` 根改用 `getRuntimeFolderPath()`。
- [ ] 3.5 `packages/ui/src/main/features/first-launch-notice-window.ts:12`：flag 路径基于 `getRuntimeFolderPath()`。
- [ ] 3.6 `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:13`：`runtimeFolderPath = getRuntimeFolderPath()`。

## 4. 验证

- [ ] 4.1 默认（未设 env）：CLI `pnpm start` 与 UI 启动，确认目录仍为 `~/.geekgeekrun` 且模板初始化、日志、缓存、扩展目录一切照旧。
- [ ] 4.2 设 `GEEKGEEKRUN_HOME=<临时目录>`：启动后确认 `config/`、`storage/`、`log/`、`cache/`、`chrome-extensions/`、`public.db` 全部落在该目录，真实 `~/.geekgeekrun` 不被读写。
- [ ] 4.3 子进程继承：主进程设自定义目录后拉起守护/worker/登录子进程，确认三者读写同一目录（例如登录写回的 `boss-cookies.json` 出现在自定义目录）。
- [ ] 4.4 相对路径/`~` 前缀：验证子进程（可能 cwd 不同）仍解析到同一绝对路径。
- [ ] 4.5 `pnpm test:unit` 全绿（含 1.3 新增用例），构建/打包无回归。
