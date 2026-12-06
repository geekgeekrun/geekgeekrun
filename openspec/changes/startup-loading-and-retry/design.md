## Context

桌面默认模式的启动链是：`main/index.ts` 的 `default` 分支 `await launchDaemon()` → `openSettingWindow()` → `whenReady` 后创建主窗口。主窗口以 `show: false` 创建，`ready-to-show` 时显示；渲染层初始路由 `/` 是 `BootstrapSplash`，它在 `onMounted` 里固定 `sleep(1500)`，然后调 `pre-enter-setting-ui`（首启协议、浏览器检查），再 `router.replace('/main-layout')`。

因此窗口出现之前有一段完全无反馈的等待；窗口出现之后的加载页又不反映守护进程状态。`launchDaemon()` 失败时只写日志并设置退出码，没有窗口也没有提示。E2E 的 `mainWindow` fixture 取 `electronApp.firstWindow()`，主窗口是首个窗口这一点不能破坏。

本变更只改 UI 侧的启动编排与状态页；守护进程的启动方式、协议、独立助手模式与 worker 均不变，因此无论守护进程当前走 `--mode=launchDaemon` 还是 `ELECTRON_RUN_AS_NODE`，本设计都成立。

## Goals / Non-Goals

**Goals:**

- 主窗口先出现，并在守护进程就绪前展示真实的启动状态。
- 失败时展示可理解的原因，由用户选择「重试」或「退出」。
- 重试可以立即重新拉起，不受自动重拉节流阻挡。
- 不新增独立 splash 窗口，不改变 E2E 的 `firstWindow` 约定。
- 保持首启协议、二次启动/单例、独立助手模式的既有语义。

**Non-Goals:**

- 不修改守护进程的启动路径、锁文件协议或 HTTP/WS 契约。
- 不改变就绪上限（30s）本身；本变更只让失败更早、更可解释。
- 不重构渲染层的其他数据加载状态。
- 不给 worker / 独立助手加启动状态页。

## Decisions

### D1 默认模式先建窗口，守护进程在后台启动

`main/index.ts` 的 `default` 分支不再 `await launchDaemon()`，而是直接调用 `openSettingWindow()`；`geekAutoStartWithBoss` / `readNoReplyAutoReminder` 等非桌面模式保持原有 `await launchDaemon()` 行为。

`openSettingWindow()` 仍然最先抢单实例锁（抢不到就 `app.exit(0)`，第二实例不会创建窗口、也不会再连一次守护进程），然后在 `whenReady` 后创建主窗口，并由一个 `startDaemonForStartup()` 单飞 Promise 在后台启动守护进程。

启动动作放在主窗口 **`ready-to-show` 之后**执行：进程身份核验里有同步的 PowerShell / ps 查询，提前执行可能阻塞主进程事件循环、推迟窗口出现。

- 备选「先建独立 splash 窗口」：会让 E2E 的 `firstWindow` 指向 splash，需要改大量断言与 fixture，且多一个窗口生命周期，不划算。
- 备选「保持先起守护进程、延长 splash」：无法消除窗口出现前的空白期。

### D2 复用 `BootstrapSplash` 作为真实状态页

状态页仍是主窗口的初始路由 `/`，只是把固定 sleep 换成真实状态机：

```
loading →（超过阈值）slow → success（路由 /main-layout）
                          ↘ failure（原因 + 重试 / 退出）
```

就绪后仍调用现有的 `pre-enter-setting-ui`（首启协议、浏览器检查），保持原来的顺序：先确认守护进程可用，再进入用户门槛与主界面。主窗口从创建到路由切换之间保留一个较短的最短展示时间（约 400ms），避免就绪很快时闪一下。

- 备选「把 pre-enter 与守护进程启动并行」：首启协议/浏览器助手都是主进程内的本地窗口，技术上可行，但会和失败态、模态窗口的层级关系打架；先串行更简单，代价约 1 秒。

### D3 启动状态走结果对象 IPC，不走 reject

新增两个 IPC（具体通道名以实现为准）：

- `startup:wait-daemon`：等待本次启动的守护进程就绪，返回
  `{ ok: true } | { ok: false, reason, message, detail? }`。
- `startup:retry-daemon`：忽略自动重拉节流、重新尝试拉起，返回同样的结果对象。
- `startup:quit`：用户点击「退出」时结束应用。

失败用**返回值**而不是 Promise reject：Electron 的 IPC 对自定义 Error 字段的序列化不可靠，渲染层需要拿到 `reason` 与可展示的 `message`；返回结构化对象也更容易单测。

主进程维护一个启动单飞 Promise：重复调用 `wait` 共享同一次启动；`retry` 会作废它并触发新一次尝试，并发点击仍共享同一次重试。

四个 handler MUST 统一兜底：即使底层 Promise 意外拒绝，也返回 `{ ok: false, reason: 'spawn-error', message }`，不能把拒绝透给渲染层。渲染层的首次 `wait` 与路由跳转同样要 catch，异常时落到失败态而不是永远停在 loading。

### D4 失败要早、要带原因

`launchDaemon()` 在派生之前先读锁分类，再在等待阶段把「等待就绪」与「派生子进程退出」竞速：

- 锁记录的 pid 存活、身份匹配，但 `/healthz` 不响应 → **不 spawn**，立即返回 `reason = 'unresponsive'`（这也是 D6 强制重启的唯一入口）；
- 锁记录的 pid 已死，或启动时间对不上（pid 被复用）→ 视为陈旧锁，继续正常拉起，由 daemon 侧的仲裁与清理处理；
- 子进程提前退出 → 立即失败，`reason = 'spawn-exit'`，携带退出码与 stderr 尾部（截断到数 KB）；
- 派生本身抛错 → `reason = 'spawn-error'`；
- 等满上限仍未就绪 → `reason = 'timeout'`；
- daemon 侧仲裁 giveup（如空锁长时间不写入）→ 沿用其错误文案，归入 `reason = 'unavailable'`。

保留现有的「超时后终止本次派生、清理陈旧锁、重试一次」逻辑，但失败信息要能区分「第一次超时 / 第二次失败」。渲染层只展示最后一次失败的原因，完整日志仍写主进程控制台。

进程身份查询是同步的（`spawnSync`）：`readProcessStartTime` MUST 带超时（3s，`windowsHide`），超时按「无法核验」返回 null。没有超时的话，PowerShell / WMI 卡住会把主进程或守护进程无限挂住。

非 Windows 分支用 `ps -o lstart=` 读启动时刻：输出随 locale 变化（中文 locale 下 `Date.parse` 解析不了），MUST 以 `LC_ALL=C` / `LANG=C` 执行；解析结果为 0 / 1970 时 MUST 视为「无法核验」返回 null，否则会把 pid 复用误判成「实例还在」。

### D5 重试语义

用户点击「重试」时，主进程按以下顺序执行：

1. 渲染层把状态切回 loading，清掉上一次的错误与「慢启动」计时，按钮进入「正在重试」并禁用。
2. 主进程取**启动单飞锁**：已有一次启动/重试在跑就共享它的结果，不并发派生。
3. 作废上一次的启动缓存与节流时间戳（`lastRelaunchAt`、`lastHealthyAt`、缓存的启动 Promise），让用户点击不被 5 秒自动重拉节流挡住。
4. **安全清理上一次尝试的残留**：
   - 上一次派生的子进程若还活着且尚未就绪 → 终止并等待 `exit`；
   - 删除锁文件前先读它：只有锁里的 pid 等于刚终止的子进程、或该 pid 已不存在（陈旧锁）时才删除；**MUST NOT 删除一个仍存活的其他实例的锁**（那会造出两个 daemon，旧实例退出时还会误删新锁）。
5. 先尝试 `connectToDaemon()`：若实例其实已经就绪（例如上一次只是超时晚到），直接复用，不再 spawn。
6. 否则走正常拉起（spawn + 等待就绪，失败早返回）。失败就返回新的结果对象，不自动再试。
7. 成功 → 建立 WS 会话 → 渲染层执行 `pre-enter-setting-ui` → 进入主界面；失败 → 重新展示失败态，允许再次重试或退出。

用户触发的重试不设自动次数上限——每次点击都是一次明确意图；系统自身不会自动无限重试。单飞与守护进程侧的单例仲裁共同保证连点不会派生多个实例。

**无响应实例**：普通重试不能杀它（可能只是忙或慢）。该场景由 D6 的「强制重启」处理，且只在失败原因为 `unresponsive` 时出现。

### D6 无响应实例的强制重启

只有当失败原因是 `unresponsive`（锁里的 pid 存活、身份匹配，但 `/healthz` 不响应）时，失败态才额外显示「强制重启」。流程：

1. 用户点击 → **二次确认**（确认框沿用项目模态框惯用法：禁止点遮罩/Esc 关闭）。
2. 取与启动/重试共用的单飞锁；若此刻实例已恢复健康，放弃强制并直接复用。
3. 重新读锁并核验身份：进程启动时间不晚于 `lock.startedAt + 容差` 才认定为当初写锁的进程；读不到启动时间、或身份不匹配（pid 被复用）→ 不杀、不删锁，提示需要人工处理。
4. 终止：先 `SIGTERM`（POSIX 下触发 daemon 的优雅清理；Windows 上等价于强制终止），轮询等待退出（约 3s）；仍未退出再 `SIGKILL`，再等待（约 5s）。
5. 确认死亡后，只有当锁内容仍指向该 pid 时才删除锁。
6. 走正常拉起并返回结果；若进程未能在限定时间内退出，返回失败并保留界面，**不启动新实例**。

为了在 UI 侧做身份核验与探活，把 `isProcessAlive` / `readProcessStartTime` 从 daemon 包移到 `@geekgeekrun/utils`（纯 Node、无框架依赖）；daemon 继续从 utils 导入，并保持 `packages/daemon/src/index.ts` 的既有导出不变。

- 备选「直接按 pid kill」：进程号可能被复用，会误杀无关进程；身份核验必须前置。
- 备选「强制重启自动升级」：在普通重试失败后自动升级为强制终止，会让「重试」变成有破坏性的操作，违背用户预期；必须单独按钮 + 二次确认。

### D7 测试注入

E2E 需要稳定地制造「启动失败」与「失败后重试成功」，而不依赖超时或真实损坏的环境：

- `GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE=always`：每次拉起立即失败；
- `GEEKGEEKRUN_TEST_DAEMON_LAUNCH_FAILURE=once`：第一次失败、第二次成功，用于验证重试链路。

该变量只在启动路径读取，未设置时没有任何行为；在代码注释中明确它仅用于测试，不进入用户文档。

- 备选「把 daemon 入口指到不存在路径」：依赖具体启动路径（Node 模式才有入口脚本），在本变更所基于的两种启动方式下不通用。

### D8 E2E 策略

- 主窗口仍是 `firstWindow`，fixture 不需要新增窗口选择逻辑。
- `smoke` 适配新的就绪时序：显式等待启动状态页出现，再等待主界面出现；不再依赖固定 1.5s。
- 新增用例：
  1. `always` 注入：启动状态页显示失败原因与「重试 / 退出」按钮，应用不退出；
  2. `once` 注入：点击「重试」后回到加载态并最终进入主界面；
  3. 点击「退出」：应用进程结束；
  4. 无响应实例：在隔离运行时目录里先起一个假进程并写入指向它的 `daemon.lock`（端口不可达），应用应快速进入 `unresponsive` 失败态并出现「强制重启」；确认后假进程被终止、新 daemon 启动、进入主界面；
  5. 独立助手模式不经过启动状态页（复用现有 standalone 用例即可，必要时加一条断言）。
- 慢启动提示（超过阈值显示「仍在启动」）通过缩短阈值或单测验证，不把真实等待拉长到数秒。

## Risks / Trade-offs

- **[启动顺序改变影响早期 IPC 假设]** → 启动状态页只调 `startup:*` 与 `pre-enter-setting-ui`；`get-daemon-endpoint` 本身会 `ensureDaemonReady`，其余数据请求都在进入主界面之后。实现时逐个核对 splash 阶段可达的 IPC。
- **[状态页时序导致 E2E 抖动]** → 用显式状态等待代替固定 sleep；最短展示时间固定且短，不影响断言；慢启动阈值不在 E2E 里靠真实等待验证。
- **[测试注入变量泄漏到生产]** → 只在启动路径读取、未设置即无行为；代码注释与测试中注明仅限 E2E。
- **[用户连点重试]** → 主进程单飞 + 守护进程单例仲裁双重兜底；不会派生多个守护进程。
- **[失败后半启动的守护进程残留]** → 退出路径依赖既有的单例与空转退出；重试路径会先清理陈旧锁再拉起。
- **[强制重启误杀无关进程]** → 二次确认 + 锁身份核验（pid + 启动时间）；读不到启动时间或身份不匹配时不允许终止。
- **[强制重启后进程未退出]** → 限时等待；仍不退出则保留失败态，不删锁、不启动新实例，避免双实例。
- **[强制重启的确认框被误关]** → 遵循项目模态框惯用法：禁止点遮罩与 Esc 关闭，只能明确点「取消/确认」。
- **[首启协议被推迟到守护进程就绪之后]** → 首次启动时若守护进程失败，用户先看到失败态而不是协议；这是刻意的，避免让用户先同意条款再发现应用起不来。

## Migration Plan

- 单次发布，无数据迁移。
- 回滚：恢复 `main/index.ts` 的 `await launchDaemon()` 与 `BootstrapSplash` 的固定等待即可；IPC 新增不影响旧行为。
- 验证顺序：单测 → `verify:*` → `build:unpack` → 目标 E2E（加载、失败、重试、强制重启、退出、standalone 不受影响）。
