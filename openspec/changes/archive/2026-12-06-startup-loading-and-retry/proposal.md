## Why

桌面入口目前在 `launchDaemon()` 就绪之后才创建窗口：等待期间用户看到的是一个完全空白的桌面，没有任何反馈；窗口出现后的 `BootstrapSplash` 又只是固定 `sleep(1500)`，与守护进程是否就绪无关。更糟的是守护进程启动失败时只写 `console.error` 并设置退出码，用户既看不到窗口也看不到原因，只能以为「双击没反应」。

启动反馈应当如实反映后台进度，并且失败时把「重试还是退出」的决定交给用户，而不是静默结束进程。

## What Changes

- 默认桌面模式改为**先创建主窗口并展示启动状态**，守护进程在后台启动，不再阻塞窗口出现。
- `BootstrapSplash` 从固定 sleep 改为**真实就绪状态页**：通过新的主进程 IPC 等待守护进程就绪；超过阈值显示「仍在启动」；就绪后路由到主界面（保留最短展示时间防止闪烁）。
- 启动失败时在同一页面展示失败原因，并提供「重试」与「退出」两个操作：
  - 「重试」重新触发守护进程拉起，保留清理陈旧锁的逻辑，并绕过 `ensureDaemonReady` 的 5 秒节流；不自动无限重试。
  - 「退出」仅在用户明确点击后结束应用，不再由失败路径静默退出。
- 当锁文件指向的实例**存活但 `/healthz` 不响应**时，失败态额外提供「强制重启」：二次确认 → 核验进程身份 → 优雅终止 → 强制终止 → 确认退出 → 清锁 → 拉起；身份无法核验或进程未退出时不得误杀、不得启动新实例。
- 失败原因优先使用派生子进程的退出信息 / stderr，其次才是超时；失败检测不应等满整个就绪上限。
- 独立助手模式、worker、守护进程自身的启动方式与协议不变；首次启动协议门槛、二次启动与单例行为保持现状。
- 新增 E2E：加载态、失败态（测试专用注入）、点击重试后恢复。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `desktop-app`: 主进程默认模式的启动顺序由「先拉起守护进程、再创建窗口」改为「先创建窗口并展示真实启动状态、后台拉起守护进程」；`openSettingWindow()` 的线性编排需要容纳并行的守护进程握手；新增「启动就绪状态与失败重试」的行为要求（加载态、慢启动提示、失败原因、重试/退出）。

## Impact

- `packages/ui/src/main/index.ts`：默认分支不再 `await launchDaemon()` 后才打开窗口。
- `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts`：主窗口创建与守护进程握手改为可并行；启动状态 IPC 注册。
- `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts`：暴露可重试的拉起入口、重置 5 秒节流、失败时快速返回并携带原因。
- `packages/ui/src/preload/index.ts` 与 `initPublicIpc` / 设置窗 IPC：新增启动状态查询 / 等待 / 重试 / 强制重启通道。
- `packages/utils`：接收 `isProcessAlive` / `readProcessStartTime` 共享工具；daemon 保持既有导出不变。
- `packages/ui/src/renderer/src/page/BootstrapSplash/index.vue` 与路由：加载、慢启动提示、失败与重试 / 强制重启界面；最短展示时间。
- E2E：`e2e/fixtures/electron-app.ts`（失败注入与启动状态等待）、`e2e/smoke.spec.ts` 或独立 spec 的加载态/失败态/重试用例。
- 不影响 daemon 的 HTTP/WS 契约、任务生命周期、独立助手模式与 worker 派生。
