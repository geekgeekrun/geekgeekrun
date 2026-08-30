## Context

运行时目录 `~/.geekgeekrun` 的路径在多个包里被**各自独立**地由 `path.join(os.homedir(), '.geekgeekrun')` 计算，彼此没有共享入口，也没有环境变量开关。已核实的调用点：

| # | 位置 | 用途 | 备注 |
|---|------|------|------|
| 1 | `packages/geek-auto-start-chat-with-boss/runtime-file-utils.mjs:24` | 配置/存储/DB 根 | **import 期副作用**：一次性升级迁移、`ensure*` |
| 2 | `packages/launch-bosszhipin-login-page-with-preload-extension/utils.mjs:9` | `chrome-extensions/` | **import 期副作用**：`mkdirSync` |
| 3 | `packages/ui/src/main/utils/overrideConsole.ts:11` | `log/` | 在函数内计算（无 import 期副作用） |
| 4 | `packages/ui/src/main/constant.ts:4` | `cache/`（Chromium 下载） | 常量 |
| 5 | `packages/ui/src/main/features/first-launch-notice-window.ts:12` | `storage/ui-first-launch-notice-flag` | 直接拼 `os.homedir()` |
| 6 | `packages/ui/src/main/flow/DOWNLOAD_DEPENDENCIES/utils/browser-history.ts:13` | `storage/last-used-browser-record` | 常量 |

进程拓扑（决定「继承」如何实现）：

- **UI 主进程**（Electron，`packages/ui/src/main/index.ts`）是一个进程根，由用户/系统启动，无上游可注入 env。
- **CLI 守护**（`daemon-main.mjs`）是另一个进程根（`pnpm start`），`spawn` `main.mjs`，`env: { ...process.env, ... }`。
- **进程管理器** `packages/pm/daemon.js` 的 `startWorker` 以 `env: { ...process.env, ...env }` 拉起 worker（`daemon.js:257-261`）；UI 经 `run-common.ts` 把 `{ ...process.env }` 传给它（`run-common.ts:36`）。

结论：**所有 spawn 点已透传 `process.env`**。只要在进程根把最终目录写进 `process.env.GEEKGEEKRUN_HOME`，全部后代自动继承。

## Goals / Non-Goals

**Goals**
- 运行时根目录可由环境变量 `GEEKGEEKRUN_HOME` 指定；未设置时行为与今日**逐字节一致**。
- 全项目经**单一入口**解析该路径，消除 6 处重复硬编码。
- 子进程（守护、worker、登录子进程）解析到与父进程**完全相同**的目录。

**Non-Goals**
- 不改默认目录名（仍是 `~/.geekgeekrun`）与其子目录布局。
- 不引入 UI 设置项/命令行参数来配置目录（仅环境变量；UI 可另起变更）。
- 不迁移用户已有数据（切换目录由用户自负，属部署行为）。
- 不改 E2E 隔离实现（后续变更再切换到 `GEEKGEEKRUN_HOME`）。

## Decisions

### D1. 环境变量名 `GEEKGEEKRUN_HOME`
沿用现有 `GEEKGEEKRUN_*` 家族（`GEEKGEEKRUN_ENABLE_LOG_TO_FILE`、`GEEKGEEKRUND_PIPE_NAME`）。语义即「geekgeekrun 的运行时家目录」。

### D2. 解析规则（纯函数，无副作用）
`getRuntimeFolderPath()`：
1. 读 `process.env.GEEKGEEKRUN_HOME`，`trim()` 后为非空字符串则采用；支持前导 `~/` 展开为 `os.homedir()`；再 `path.resolve()` 归一为绝对路径。
2. 否则回退 `path.join(os.homedir(), '.geekgeekrun')`。

模块**不得**在 import 期执行任何 `mkdir`/迁移（与现有 `runtime-file-utils.mjs` 的副作用解耦），仅导出纯函数与常量 `RUNTIME_DIR_ENV_KEY`。

### D3. 归一化写回 env
`normalizeRuntimeDirEnv()`：调用 `getRuntimeFolderPath()` 得到绝对路径，写回 `process.env[RUNTIME_DIR_ENV_KEY]` 并返回。作用有二：
- 用户已设 `GEEKGEEKRUN_HOME`（可能是相对路径/含 `~`）→ 归一为绝对路径再传给子进程，避免子进程 cwd 不同导致解析漂移。
- 用户**未设** → 把默认绝对路径显式写入 env，使子进程即便 `os.homedir()` 不同也解析到同一目录。

### D4. 入口顺序：bootstrap-first-import
ESM 会**先求值被 import 的模块**再执行本模块体，而调用点 1、2 有 import 期副作用。因此不能把归一化写在入口文件的函数体里——那太晚。方案：在每个**进程根**的入口文件，把归一化放进一个**最先被 import**的极小 bootstrap 模块，确保它在其它 import 的副作用之前求值：

```js
// packages/ui/src/main/index.ts —— 第一行 import
import './utils/bootstrap-runtime-dir'   // 内部：normalizeRuntimeDirEnv()
import overrideConsole from './utils/overrideConsole'
// ...其余 import
```

CLI 守护 `daemon-main.mjs` 同理把 `normalizeRuntimeDirEnv()` 作为**首个 import 的副作用**，在 `spawn` `main.mjs` 之前完成。`main.mjs`、`pm/daemon.js`、worker 都是**子进程**，spawn 时已从父进程 env 继承绝对路径，其自身模块加载即读到正确值，无需再放 bootstrap（但读取仍走同一 `getRuntimeFolderPath()`，天然一致）。

### D5. 消费点改造
调用点 1–6 一律改为 `getRuntimeFolderPath()` 派生：
- `runtime-file-utils.mjs`：`const runtimeFolderPath = getRuntimeFolderPath()`（其余 `config/`、`storage/`、`ensure*` 不变）。
- `constant.ts`：`cacheDir = path.join(getRuntimeFolderPath(), 'cache')`。
- `overrideConsole.ts` / `browser-history.ts` / `first-launch-notice-window.ts`：同法替换。
- `launch-bosszhipin.../utils.mjs`：`runtimeFolderPath = getRuntimeFolderPath()`；保留其 `mkdir` 副作用（此时 env 已被父进程归一化）。

### D6. 解析器落在 `@geekgeekrun/utils`
UI 与所有 `.mjs` 包都能 `import '@geekgeekrun/utils/runtime-dir.mjs'`（UI 已在用 `@geekgeekrun/utils/sleep.mjs` 等子路径）。用 `.mjs` 保证 ESM 一致，TS 侧按现有对 `.mjs` 的用法直接引入。

## Risks / Trade-offs

- **[高] 副作用先于归一化**：若某入口未按 D4 把 bootstrap 放在首个 import，调用点 1/2 会在旧 `os.homedir()` 下建目录。缓解：入口只有 2 个根，改造后人工核对 import 顺序，并加一条针对「设了 `GEEKGEEKRUN_HOME` 后配置落在自定义目录」的验证。
- **[中] TS 引 `.mjs`**：electron-vite 打包 UI 主进程时需能解析该子路径。缓解：与既有 `sleep.mjs` 用法相同，已验证可行；必要时补 `.d.ts`。
- **[低] 相对路径/`~` 歧义**：统一在 `normalizeRuntimeDirEnv()` 里 `resolve` + 展开 `~`，子进程只看到绝对路径。
- **[低] 用户中途改 env**：只在进程根读一次并归一化；运行期改 env 不生效（符合预期）。

## Migration / Rollout

- 纯增量：不设 `GEEKGEEKRUN_HOME` 时零行为变化，无需数据迁移。
- 设了 `GEEKGEEKRUN_HOME` 指向新目录时，首启逻辑（`ensureConfigFileExist` / `ensureStorageFileExist`）会像全新安装一样在新目录铺模板。

## Open Questions

- 是否同时支持 `GEEKGEEKRUN_HOME` 指向的目录**不存在时自动创建根**？倾向「是」，交由既有 `ensureRuntimeFolderPathExist()` 处理（它已 `mkdir` 根与 `config`/`storage`）。
- 是否需要在 UI 中展示当前生效的运行时目录（便于排错）？可作为后续小改进。
