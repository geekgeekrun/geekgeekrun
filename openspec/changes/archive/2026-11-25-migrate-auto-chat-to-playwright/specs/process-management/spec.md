## MODIFIED Requirements

### Requirement: Electron 三进程模型（UI / 守护 / worker）

系统在 Electron 形态下 SHALL 通过同一可执行文件（`process.argv[0]`）按 `--mode` 参数反复自我 spawn，形成三种进程角色：默认分支为 UI 进程（`GEEKGEEKRUN_PROCESS_ROLE = 'ui'`），`--mode=launchDaemon` 为守护进程（加载守护进程入口），`--mode=geekAutoStartWithBossMain` / `readNoReplyAutoReminderMain` 等内部模式为承载 Playwright 浏览器自动化的 worker 进程。UI 进程 SHALL 先 `launchDaemon()` 再 `openSettingWindow()`；worker 进程 MUST 通过守护进程把状态回传 UI。

#### Scenario: UI 进程启动时拉起守护进程

- **WHEN** UI 进程调用 `launchDaemon()`，先确保一个持久化管道名 `ipc-pipe-name`（存于 storage 文件）并尝试 `connectToDaemon()`
- **THEN** 若连接失败，系统 SHALL `spawn(process.argv[0], ['--mode=launchDaemon'], { detached, stdio: [...,'pipe'] })` 拉起守护进程，并通过 `/healthz` 探活轮询确认就绪；端口/管道冲突时换名重试一次

#### Scenario: 用户点击开始自动开聊触发 worker spawn

- **WHEN** 用户点击「开始自动开聊」，UI 侧 `runCommon({ mode })` 向守护进程发送 `start-worker`
- **THEN** 守护进程 SHALL 以 `spawn(process.argv[0], ['--mode=...Main', '--run-record-id', ...])` 启动独立 Electron worker 子进程，worker 反向 `connectToDaemon()` 并发 `ping`

#### Scenario: worker 使用 Playwright 浏览器自动化

- **WHEN** 检查 worker 的浏览器启动与页面操作实现
- **THEN** 自动开聊与已读不回 worker SHALL 使用 Playwright 基座
- **AND** MUST NOT 依赖 `initPuppeteer()`、`puppeteer.launch` 或 `PUPPETEER_EXECUTABLE_PATH`
