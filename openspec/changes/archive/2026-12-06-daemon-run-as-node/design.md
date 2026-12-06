## Context

当前守护进程的启动链是：UI 主进程 `launchDaemon()` → `spawn(process.argv[0], [...入口参数, '--mode=launchDaemon'])` → UI 主 bundle 的 `LAUNCH_DAEMON.ts` → `startSingletonDaemonService()`。这条链让守护进程先付出一次完整 Electron 主进程的启动成本；就绪判据是锁文件里出现合法的 `port + token` 且 `/healthz` 可达，而锁文件要等 Nest 初始化与 `app.listen()` 之后才写入。

`@geekgeekrun/daemon` 本身不 import Electron（`daemon/src`、`utils` 及其它 workspace 依赖均已扫描确认），MCP 与 `pnpm start` 链路早已直接用纯 Node 运行 `packages/daemon/dist/index.js`。界面侧只是没有采用这条路径。

打包产物上已验证：`ELECTRON_RUN_AS_NODE=1` 下可直接运行 `app.asar` 内的守护进程入口；asar 内 ESM、`require(esm)`、`better-sqlite3`（Electron ABI）与 TypeORM 迁移均可用；冷启动约 1.8 秒、热启动约 0.6 秒写完锁并监听（当前 Electron 主进程路径为 11–12 秒）。

约束：界面与 worker 必须继续以普通 Electron 运行；打包与开发两种布局都要工作；单例仲裁、空转退出、HTTP/WS 契约不变。

## Goals / Non-Goals

**Goals:**

- 守护进程以非图形的 Node 模式启动，并保持对外行为（锁文件、`/healthz`、会话、空转退出、界面派生）不变。
- Node 模式只作用于守护进程自身，不向任何子进程泄漏。
- 开发（pnpm 软链）与打包（`app.asar`）两种入口解析都成立。
- 版本号与界面应用保持一致。

**Non-Goals:**

- worker 的纯 Node 化（需要新的 worker 入口与 Node 版退出守卫，另立变更）。
- 修改 HTTP / WebSocket 协议、退出原因语义、就绪等待时长（保留 30 秒）。
- 修正 `runner-runtime` 规范中「任务默认以非图形模式运行」的既有表述漂移——本变更不改变 worker 行为。
- 移除旧的 `--mode=launchDaemon` 分支（保留一个版本用于回滚与排障，后续清理）。

## Decisions

### D1 直接复用守护进程包的 CLI 入口，不新增 UI 构建入口

界面侧 spawn 应用可执行文件并传入 `@geekgeekrun/daemon` 的入口脚本：

```
spawn(process.argv[0], [daemonEntry], {
  detached: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', GEEKGEEKRUN_APP_VERSION: app.getVersion() }
})
```

入口路径由 UI 主进程解析包入口得到（开发经 pnpm 软链、打包在 `app.asar` 内的 `node_modules`），不在构建配置里新增入口。

- 已验证：该 CLI 入口在 `asar` 内可直接执行，`invokedDirectly` 的 `realpathSync` 判定在 asar 路径下成立。
- 备选「新增 electron-vite 构建入口」：需要新增输入、约定产物名并在开发/打包两侧维护路径，收益只是少一个 `require.resolve`，不划算。
- 备选「继续用 `--mode=launchDaemon`」：保持现状，无法获得启动收益。

### D2 版本号由界面显式注入

新增 `GEEKGEEKRUN_APP_VERSION`：UI 拉起守护进程时写入 `app.getVersion()`；守护进程 CLI 入口优先读取该变量，缺省回退到自身 `package.json`。锁文件、`/healthz`、`/api/skills` 的版本号语义因此保持不变。

- 备选「沿用守护进程包版本」：`/api/skills` 的 `appVersion` 会从界面版本（如 0.17.5）变成包版本（0.0.1），属于可观察的回归。
- 备选「命令行参数」：会污染从任务参数到 `process.argv` 的既有解析约定。

### D3 环境隔离放在守护进程启动函数的最早期

在 `bootstrapDaemonService()` 进入时立即 `delete process.env.ELECTRON_RUN_AS_NODE`，早于任何子进程派生。它覆盖 CLI、`startSingletonDaemonService()` 与直接调用 bootstrap 的测试，且变量未设置时是无操作。实现时从最初设想的 `startSingletonDaemonService()` 下移到 bootstrap——后者才是所有启动路径的共同入口。

- 备选「在每个 spawn 点过滤」：当前有界面请求、任务派生、known-worker 三处，再加未来新增点，靠记性必然会漏。
- 若将来某个子进程确实需要 Node 语义，由该派生点显式加回，与“只有守护进程用 Node 模式”的边界一致。

### D4 不保留 Electron 主进程自动回退

Node 模式把就绪时间压到 1 秒量级，30 秒上限有充足余量；自动回退会长期保留一条慢路径，并掩盖 Node 模式失效。若可执行文件因 `RunAsNode` fuse 被关闭而无法进入 Node 模式，拉起方应按超时失败处理，而不是静默启动成界面进程。

旧 `--mode=launchDaemon` 分支本身保留在代码里一个版本，只用于人工回滚与排障，不参与自动决策。

### D5 worker 与界面保持普通 Electron

本次不改 worker 的派生参数与退出守卫。`packages/daemon/src/runtime/runtime.ts` 中 `defaultRuntimeSpec()` 为 worker 预留的 `ELECTRON_RUN_AS_NODE` 在当前默认路径不会生效，属于死配置；按“只有守护进程使用 Node 模式”的原则移除，并同步调整相应测试。worker 的运行时行为不变。

### D6 平台与打包

- Windows 为验证平台；macOS / Linux 上守护进程不创建窗口、不涉及 Dock，预期无需平台分支，但需在实现时确认入口解析路径。
- `electron-builder.yml` 未配置 `electronFuses`，`RunAsNode` 默认为开启；实现中不新增关闭该 fuse 的配置。
- asar 内的原生模块与 ESM 加载已在打包产物上实测可用，不新增解包规则。

## Risks / Trade-offs

- **[RunAsNode fuse 被意外关闭]** → 守护进程会退化为启动界面主进程，就绪必然超时。缓解：不配置 fuse；使用打包产物 E2E 覆盖启动链路；失败时错误信息明确指出“守护进程未就绪”。
- **[入口路径在开发/打包间不一致]** → 解析失败或指到开发目录的 Electron 包。缓解：统一经包解析取得入口，并在 `build:unpack` 产物上跑 E2E。
- **[环境隔离遗漏新的派生点]** → 子进程继承 Node 模式后窗口起不来。缓解：在启动函数集中清洗；新增单测断言守护进程派生子进程时不带该变量。
- **[版本号注入缺失]** → 回退为守护进程包版本，`/api/skills` 的 `appVersion` 降级。缓解：UI 拉起路径固定注入；单测覆盖注入值。
- **[旧入口长期保留]** → 两条启动路径并存，易混淆。缓解：标注废弃，下个变更删除；默认路径只走 Node 模式。
- **[热缓存下启动收益不明显]** → devbox 上同一打包产物的热缓存实测：Node 模式 926ms、旧 `--mode=launchDaemon` 844ms，两者接近；11–12s 是原故障现场（冷缓存与安全软件）的数字，未能在 devbox 复现。本变更的确定收益是守护进程不再初始化图形子系统、极端冷启动不再受 Chromium 影响，不能以热缓存对比衡量；若收益不足，回滚只需恢复 spawn 参数。

## Migration Plan

- 单次发布，无数据迁移。默认启动路径切换为 Node 模式；旧 `--mode=launchDaemon` 分支保留但不被调用。
- 回滚：把 `launchDaemon()` 的 spawn 参数改回 `--mode=launchDaemon` 即可，协议与锁文件格式未变。
- 验证顺序：单测 → `verify:worker-clean` / typecheck 棘轮 → `build:unpack` → 目标 E2E（守护进程启动、界面子进程、worker 派生、空转退出）。
