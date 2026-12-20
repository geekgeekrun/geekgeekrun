## MODIFIED Requirements

### Requirement: Electron 三进程模型（UI / 守护 / worker）

系统 SHALL 通过同一可执行文件（`process.argv[0]`）派生三种进程角色：UI 进程（默认分支，`GEEKGEEKRUN_PROCESS_ROLE = 'ui'`）、守护进程、以及承载 Playwright 浏览器自动化的 worker 进程。UI 进程 SHALL 先 `launchDaemon()` 再 `openSettingWindow()`；worker 进程 MUST 通过守护进程把状态回传 UI。

守护进程 MUST 以非图形的 Node 模式启动（`ELECTRON_RUN_AS_NODE`），直接运行守护进程包自己的入口，MUST NOT 经界面主入口的 `--mode=launchDaemon` 分支启动。worker 进程 SHALL 继续以 `--mode=<worker 模式>` 的普通 Electron 子进程启动，其派生方式、退出语义与生命周期不因守护进程的运行时改变而改变。只有守护进程使用 Node 模式；界面进程与 worker 进程 MUST NOT 使用。

#### Scenario: UI 进程启动时拉起守护进程

- **WHEN** UI 进程调用 `launchDaemon()`，且 `connectToDaemon()` 失败
- **THEN** 系统 SHALL 以 `spawn(process.argv[0], [守护进程入口], { detached, stdio: [..., 'pipe'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })` 拉起守护进程，并通过锁文件与 `/healthz` 轮询确认就绪（总时限不少于 30 秒）
- **AND** 若等待超时，系统 SHALL 终止本次派生的进程、清理可能残留的陈旧锁，并重试一次

#### Scenario: 用户点击开始自动开聊触发 worker spawn

- **WHEN** 用户点击「开始自动开聊」，UI 侧 `runCommon({ mode })` 向守护进程发送 `start-worker`
- **THEN** 守护进程 SHALL 以 `spawn(process.argv[0], ['--mode=...Main', '--run-record-id', ...])` 启动独立 Electron worker 子进程，worker 反向 `connectToDaemon()` 并发 `ping`

#### Scenario: worker 使用 Playwright 浏览器自动化

- **WHEN** 检查 worker 的浏览器启动与页面操作实现
- **THEN** 自动开聊与已读不回 worker SHALL 使用 Playwright 基座
- **AND** MUST NOT 依赖 `initPuppeteer()`、`puppeteer.launch` 或 `PUPPETEER_EXECUTABLE_PATH`

## ADDED Requirements

### Requirement: 守护进程的 Node 模式与子进程环境隔离

守护进程 MUST 能在不依赖 Electron 主进程 API（`app` / `dialog` / `ipcMain` / `BrowserWindow` 等）的情况下完成全部启动步骤：取得单例锁、监听回环端口、写锁文件并提供 `/healthz`。

守护进程在启动后 MUST 立即从**自身**环境变量中移除 `ELECTRON_RUN_AS_NODE`，再派生任何子进程。派生界面进程（消息框、助手窗口）与 worker 时，子进程 MUST NOT 继承 Node 模式，仍以普通 Electron 进程启动。若将来有个别子进程需要 Node 语义，MUST 由该派生点显式声明，MUST NOT 依赖继承。

守护进程写入锁文件与通过 `/healthz` 暴露的版本号 SHALL 与拉起它的界面应用版本一致，不得因入口切换回退为守护进程包自身的版本号。

#### Scenario: 守护进程不依赖 Electron 主进程 API

- **WHEN** 以 `ELECTRON_RUN_AS_NODE=1` 启动守护进程入口
- **THEN** 守护进程 SHALL 完成锁文件写入、端口监听与 `/healthz` 响应，启动路径中 MUST NOT 出现对 Electron 主进程 API 的调用

#### Scenario: 界面子进程不继承 Node 模式

- **WHEN** 守护进程为界面请求派生消息框或独立助手窗口
- **THEN** 子进程 MUST NOT 带有 `ELECTRON_RUN_AS_NODE`，并 SHALL 以普通 Electron 进程创建窗口

#### Scenario: worker 不继承 Node 模式

- **WHEN** 守护进程派生自动开聊或已读不回 worker
- **THEN** 子进程 MUST NOT 带有 `ELECTRON_RUN_AS_NODE`，worker 的运行时行为与本次变更前一致

#### Scenario: 版本号与界面一致

- **WHEN** 界面以 `ELECTRON_RUN_AS_NODE` 拉起守护进程并完成就绪
- **THEN** 锁文件与 `/healthz` 中的版本号 SHALL 等于界面应用版本

#### Scenario: Node 模式不可用时显式失败

- **WHEN** 当前可执行文件因构建配置（如 `RunAsNode` fuse 被关闭）无法进入 Node 模式
- **THEN** 系统 MUST NOT 把它当作守护进程已就绪；拉起方 SHALL 在 30 秒时限内超时、清理本次派生的进程与陈旧锁，并向用户报告启动失败
