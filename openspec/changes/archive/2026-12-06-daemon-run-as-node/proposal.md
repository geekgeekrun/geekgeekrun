## Why

守护进程目前以完整 Electron 主进程启动（`--mode=launchDaemon`），Windows 冷启动实测需要 11–12 秒才写锁并监听，超过界面的就绪等待窗口，导致「界面超时 → 杀掉半启动的守护进程 → 重新冷启动 → 再次超时」；最终起来的守护进程没有会话连入，又在两级宽限期后空转退出。

守护进程本身不使用任何 Electron API（无 `dialog` / `ipcMain` / `app` 依赖），只是被 Electron 主进程的启动成本拖慢。以 `ELECTRON_RUN_AS_NODE` 启动时，实测冷启动约 1.8 秒、热启动约 0.6 秒即可写锁并监听。本次变更只改变守护进程的启动方式，界面与 worker 仍由普通 Electron 承载。

## What Changes

- 界面拉起守护进程时，以 `ELECTRON_RUN_AS_NODE=1` spawn 应用可执行文件并直接运行守护进程包自己的入口，不再经 `--mode=launchDaemon` 的 Electron 主入口。
- 守护进程启动后立即从自身环境删除 `ELECTRON_RUN_AS_NODE`，保证它派生的界面子进程与 worker 仍以普通 Electron 启动（只有守护进程使用 Node 模式）。
- 守护进程版本号改由界面通过显式环境变量注入；锁文件、`/healthz`、技能端点对外暴露的 `version` / `appVersion` 保持不变。
- 清理任务运行时默认值中为 worker 预留、但当前不会生效的 `ELECTRON_RUN_AS_NODE` 注入，避免以后被误接通成「worker 也用 Node 模式」。
- 保留 30 秒就绪等待与「清理陈旧锁后重试一次」的失败处理；不新增自动回退到 Electron 主进程的路径。
- 界面、worker、HTTP/WS 协议、单例仲裁与空转退出的语义不变。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `process-management`: 「Electron 三进程模型（UI / 守护 / worker）」中守护进程的启动方式改为非图形的 Node 模式，并新增环境隔离与版本注入的行为要求；界面与 worker 的角色及派生方式不变。

## Impact

- `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts`：派生参数、入口路径解析与环境变量注入。
- `packages/daemon/src/index.ts`：启动时清洗 `ELECTRON_RUN_AS_NODE`；CLI 入口接受界面注入的版本号。
- `packages/daemon/src/runtime/runtime.ts`：移除未生效的 worker 侧 `ELECTRON_RUN_AS_NODE` 默认值（及对应测试）。
- `packages/ui/src/main/flow/LAUNCH_DAEMON.ts` 与 `main/index.ts` 的 `launchDaemon` 分支：在界面侧保留还是删除由设计决定。
- 打包与开发两种入口路径（`app.asar` 内入口 / pnpm 软链）；依赖 Electron 的 `RunAsNode` fuse 保持开启。
- 测试：launch-daemon 单测、daemon 启动测试、打包产物上的 E2E（守护进程启动、界面子进程与 worker 派生、空转退出）。
- 不影响渲染层、daemon 的 HTTP/WebSocket 契约与任务退出原因语义。
