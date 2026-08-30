## Why

守护进程今天没有生命周期，也没有进程边界，只有一堆各自为战的补丁：

- **它永远不退出**。`pm/daemon.js` 里没有任何自行退出的逻辑——被拉起后即使一个 worker 都没有、一个客户端都没连，它也会一直挂着。首次启动时用户未同意协议、UI 走 `app.exit(0)` 的那条路径尤其明显：daemon 已被 `launchDaemon()` 拉起，却永远等不到任何人连上来。
- **它只杀得动直接子进程**。`stopWorker()` 对 worker 自身 `kill('SIGTERM')`，完全不触及 worker 派生的浏览器。worker 侧只能靠 `attachListenerForKillSelfOnParentExited` 每 1000ms `process.kill(ppid, 0)` 轮询自杀来兜底——这既慢又跨不过中间进程。证据是 E2E 已经不得不加 `globalTeardown` 按运行时目录前缀统扫残留进程，注释里写明「守护进程是 detached spawn 的，出现在进程表里有延迟——若恰好在清扫之后才出现，就会成为孤儿（PPID=1）」。
- **它没有单例锁**。daemon 侧靠「连不上就拉起」这个启发式，竞态窗口很大；UI 侧 `openSettingWindow()` 第 11 行留着 `// TODO: singleton lock`，第二实例直接 `app.exit(0)` 且 **argv 被整个丢弃**。
- **归属关系只有半个**。`socketToWorkerIdSetMap` 已经能在 socket 断开时停掉它名下的 worker，但这是唯一一处归属，且没有名字、没有例外机制（比如「这个任务要常驻」）。

本变更是 P2：把上面四件事收进**一套显式的生命周期模型**——会话（Session）、任务（Task）、归属（Owner）三个概念，加上进程组级别的清理。

它是整个重构里风险最高的一段，也是收益最集中的一段：`migrate-read-no-reply-reminder` 提案自己标出的最大风险（Playwright 没有 `browser.process().kill()` 的等价物，改 `close()` 后残留进程会随轮次累积）正好由本变更的进程组清理兜住。

## What Changes

- **三个显式概念取代现有的隐式记账**：
  - **Session**：一条 WS 连接 = 一个会话（UI 主窗、未来的浏览器标签页、MCP server、CLI 都是），取代 `userProcessClients`；
  - **Task**：取代 worker，同时具备 `taskId`（uuid，进程实例身份）与 `singletonKey`（原 `workerId`，如 `geekAutoStartWithBossMain`，用于幂等去重）；
  - **Owner**：每个 task 三选一——`session:<id>`（会话死则任务死）、`schedule:<id>`（定时任务拉起）、`detached`（显式常驻，MCP / CLI 用）。
- **状态从 `pm/daemon.js` 提出来**，成为新旧两扇门共同依赖的一份（P1 刻意没做这件事，见其 design D2）。
- **空转自杀**：`sessions === 0 && tasks === 0 && schedules === 0` 时退出，配两个宽限期——启动后 `GRACE_STARTUP_MS`（10s）内不判、最后一个会话断开后再等 `GRACE_IDLE_MS`（30s）且期间任何新连接都取消计时。配置了定时任务则**永不**空转退出；`--keep-alive` 显式常驻。
- **单例锁正式生效**：P1 已写下的锁文件从「只写不判」升级为完整仲裁——`fs.open(path, 'wx')` 原子创建，四种情形（拿到 / 没拿到但对方活着则复用并 `exit(0)` / 陈旧锁则删除后带随机退避重试 / 探活失败但 pid 存在则用 `startedAt` 与可执行名交叉核验后接管）。**不拿端口当锁**。
- **UI 侧单例改为转发 argv**：保留 `requestSingleInstanceLock()`，但第二实例的 `app.exit(0)` 换成经 `second-instance` 事件把 argv 转发给首实例——P5 的助手 `--mode` 需要这个能力，今天的丢弃行为会直接挡住它。
- **进程组级清理**，三条规则各有各的实现：
  - *daemon 死 → 全部后代死*：POSIX 下 `detached: true` 让每个 task 自成进程组，停止时 `kill(-pgid)`；Windows 下用 Job Object（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`），退化路径 `taskkill /PID x /T /F`。浏览器由 worker 派生，天然落在同一组。
  - *task 停止 → 它的浏览器死*：先 graceful（下发 `stop`，worker 自己关浏览器并上报），`STOP_GRACE_MS`（8s）超时后杀整组；第三道兜底是浏览器 `--user-data-dir` 里嵌 `taskId`，可按此匹配残杀。
  - *会话断开 → 其名下 task 死*：把 `socketToWorkerIdSetMap` 正式化为 owner 模型，`detached` 不受影响。
- **worker 侧的孤儿自杀改判据**：从「每秒轮询 ppid」改为「与 daemon 的连接断开即自杀」（更快、更准、跨得过中间进程），ppid 轮询保留作兜底而非主路径。
- **不做**：不迁移数据面（P4）、不改退出码语义（P3，本变更仍按现有退出码判定重启）、不引入定时任务的**调度执行**（本变更只读 `schedules.json` 用于空转判定，见 design Open Questions）。

## Capabilities

### New Capabilities

- `daemon-lifecycle`: 守护进程的生命周期与进程边界契约——Session / Task / Owner 三个概念的定义与不变式、空转退出的判定与宽限期、单例锁的四种仲裁情形、以及「父死则整个进程组连同浏览器一并消失」的清理保证与升级路径。

### Modified Capabilities

- `daemon-service`: 「锁文件作为服务发现」requirement 从「本阶段只写不判」升级为完整的单例仲裁语义；WebSocket 会话从「不产生任何副作用」升级为「会话即归属主体，断开时回收其名下 task」。
- `process-management`: 三条 requirement 随之改写——worker 生命周期与自动重启（引入 taskId / singletonKey 双身份与进程组停止）、stoppedWorkers 停止/重启竞态防护（并入 owner 模型）、worker 侧回路的孤儿自杀（判据从 ppid 轮询改为连接断开）。
- `desktop-app`: 「主进程窗口体系与桌面模式分发」requirement 补充单例语义——第二实例 MUST NOT 丢弃 argv，而是经 `second-instance` 转发给首实例。

## Impact

- **改动**：`packages/pm/daemon.js`（状态提取 + 停止路径改进程组，本变更改动最重的一处）、`packages/daemon/`（生命周期、锁仲裁、owner 模型）、`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts`（单例 + argv 转发）、`packages/ui/src/main/utils/attachListenerForKillSelfOnParentExited.ts`（判据改写）、`packages/ui/src/main/features/run-common.ts`（task 身份）。
- **新增**：`~/.geekgeekrun/config/schedules.json`（本变更只读不写，仅用于空转判定）。
- **平台**：Windows 的 Job Object 分支**无法在本仓库当前的开发机（macOS）上验证**——POSIX 走进程组分支。Windows 分支必须在 Windows 上另跑一遍，否则等于没测。这是本变更最大的验证缺口，已在 design 与 tasks 中单列。
- **测试**：新增大量真实进程集成测试（傀儡 task + 孙子进程，验证连坐、归属回收、graceful 升级、锁仲裁并发、空转计时可取消）；E2E 新增「关掉全部窗口后 daemon 退出」「运行中关 UI 任务与 Chromium 一并退出」「首启未同意协议后 daemon 自行退出」。
- **验收信号**：`globalTeardown` 应当**扫不到任何残留进程**。它今天是必需的兜底，本变更之后它的作用应退化为纯保险——这是清理真正生效的最直接证据。
- **风险**：高。详见 design。
- **后续解锁**：P5（助手 `--mode` 需要 argv 转发）、P7（MCP 会话需要 owner 模型）。
