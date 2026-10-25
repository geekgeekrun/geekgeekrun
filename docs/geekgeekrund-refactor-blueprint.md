# geekgeekrund 重构蓝图

把 `packages/pm/daemon.js` 这个 530 行的转发器，升格成一个**有生命周期、有边界、有 API 的本地服务端**：
HTTP + WebSocket 取代文件管道，进程组取代「杀单个 PID」，退出原因取代退出码，
并让 UI、Runner、MCP 都只是它的客户端。

---

## 00 · 现状核对（已在源码确认，不是推测）

| 面 | 现状 |
|----|------|
| **守护进程** | `packages/pm/daemon.js` 用 `net` 监听命名管道 / Unix socket，JSONL + `split2`，靠 `_callbackUuid` 做请求–响应配对，fd 3 传 `DAEMON_READY` 握手。**没有任何自行退出的逻辑**——起来了就一直在。 |
| **进程清理** | `stopWorker()` 只对 worker 自身 `kill('SIGTERM')`，不触及它派生的浏览器。worker 侧靠 `attachListenerForKillSelfOnParentExited` 每 1000ms 轮询 `process.kill(ppid, 0)` 自杀。E2E 已经不得不加 `globalTeardown` 兜底清扫残留进程——这就是症状。 |
| **单例** | `OPEN_SETTING_WINDOW/index.ts:11` 留着 `// TODO: singleton lock`；第二实例直接 `app.exit(0)`，**argv 被丢弃**——这正好挡住了「第 5 项：助手作为独立 `--mode`」。daemon 侧则完全没有锁，靠「连不上就拉起」这个竞态窗口很大的启发式。 |
| **退出码** | 两份枚举各自维护（`ui/src/common/enums/auto-start-chat.ts` 多一个 `LLM_UNAVAILABLE=86`），重启策略靠环境变量 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 传逗号分隔的数字进 daemon。 |
| **数据库** | **四个进程各自 `initDb(getPublicDbFilePath())` 打开同一个 `storage/public.db`**：UI 的 worker_threads 线程、开聊 worker、已读不回 worker、站点注入。UI 侧还有一套与 `_callbackUuid` 同构、只是换成 `MessagePort` 的 `_uuid` 配对。 |
| **助手窗口** | 浏览器助手 / Cookie 助手 / 简历编辑 / LLM 配置 / 复聊模拟的 `ipcMain.handle` 全部挤在 `OPEN_SETTING_WINDOW/ipc/index.ts`（611 行）里，且依赖 `parent: mainWindow, modal: true`——脱离主窗口就起不来。 |

### 一个贯穿全局的约束：worker 里的 Electron 依赖，本质只是「UI 出口」

三个 worker 入口（`GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN`、`READ_NO_REPLY_AUTO_REMINDER_MAIN`、`LAUNCH_BOSS_SITE`）
都 `import { app, dialog } from 'electron'`。逐处看过之后，它们做的事只有三类：

| 用法 | 出现处 | 实质 |
|------|--------|------|
| `dialog.showMessageBox(...)` | 开聊 ×2、已读不回 ×4、站点注入 ×1 | 纯粹的模态提示，最多需要一个「确定 / 取消」的回值 |
| `configWithBrowserAssistant()` / `loginWithCookieAssistant()` | 三个入口共 5 处 | 在 worker 进程里**就地创建 BrowserWindow** |
| `app.exit(code)` / `app.whenReady()` / `window-all-closed` preventDefault / `initPublicIpc()` | 各入口开头与退出点 | 只是为了让这个进程**有资格开窗**而存在的 Electron 样板 |

也就是说，worker 没有一处真正需要 Electron 的能力——它只是需要**一个向用户说话的出口**。

**方案：UI 出口改成 spawn 独立进程。** worker 需要弹窗或需要用户动手时，不再自己开窗，
而是请求 daemon 起一个 UI 任务，阻塞等它的结果：

- `dialog.showMessageBox(opt)` → `--mode=messageBox`，选项经临时 JSON 文件传入，用户的选择经结果回传；
- `configWithBrowserAssistant({ autoFind: true })` → `--mode=browserAssistant --auto-find`；
- `loginWithCookieAssistant()` → `--mode=cookieAssistant`；
- `app.exit(code)` → `process.exit()`（并入 ③ 的退出原因上报）；
- `app.whenReady()` / `window-all-closed` / `initPublicIpc()` 在 worker 里**整段删除**——它们存在的唯一理由就是开窗。

**由 daemon 代为 spawn，而不是 worker 自己 spawn。** 这样 UI 进程也是一个 task，纳入同一套归属与清理；
否则 worker 被强杀时，它开出来的窗口会变成孤儿。worker 侧的接口是一次会挂起的
`POST /api/ui-requests`，一直等到窗口关闭才带着结果返回。

这条设计让第 5 项需求不只是「用户可以单独启动助手」——**它同时是 worker 去 Electron 化的载体**：
`--mode` 化的助手就是 worker 的 UI 出口。做完之后 worker 是一段纯 Node 脚本，
第 2 项里「Runner 可指定 Node / Bun / Deno」的硬前置随之消失，
**Runner 运行时与 UI 运行时就此分离**——UI 进程永远是 Electron，Runner 想跑在什么上都行。

---

## 01 · 目标架构：一个 daemon，三类归属，两条通道

```mermaid
graph TD
    D["geekgeekrund<br/>127.0.0.1:0 · WS /events · HTTP /api · 单例锁"]

    D -.会话.-> S1["UI 主窗<br/>Electron"]
    D -.会话.-> S2["浏览器 UI<br/>未来形态"]
    D -.会话.-> S3["MCP / CLI<br/>stdio"]

    D ==派生+归属==> T1["自动开聊 worker<br/>pgid = pid · GGR_TASK_ID"]
    D ==派生+归属==> T2["已读不回 worker<br/>pgid = pid · GGR_TASK_ID"]

    T1 ==> B1["Chromium<br/>+ renderer / gpu 后代"]
    T2 ==> B2["Chromium<br/>+ renderer / gpu 后代"]
```

- 虚线（会话）：断开 → 其名下任务停止
- 粗线（派生 + 归属）：父死 → 整组连同浏览器全灭

归属（ownership）而非仅仅是父子关系，是本次重构的核心概念。

### 三个新概念

| 概念 | 含义 |
|------|------|
| **Session** | 一条 WS 连接 = 一个会话。UI 主窗、未来的浏览器标签页、MCP server、CLI 都是会话。取代现在的 `userProcessClients`。 |
| **Task** | 取代 `worker`。有 `taskId`（uuid，进程实例身份）与 `singletonKey`（原 `workerId`，如 `geekAutoStartWithBossMain`，用于幂等去重）。 |
| **Owner** | 每个 task 三选一：`session:<id>`（会话死则任务死）、`schedule:<id>`（定时任务拉起）、`detached`（显式请求常驻，MCP / CLI 用）。这条是「任务退出后关联子进程也要退出」的形式化表达。 |

### 两条通道

- **HTTP** —— 所有**请求–响应**：数据库增删改查、配置读写、任务启停、定时任务 CRUD、运行时探测。
  `_callbackUuid` 与 `_uuid` 两套手写配对机制一起删掉，HTTP 自带请求–响应语义。
- **WebSocket** —— 只做**单向广播**：`task.started` / `task.exited` / `task.screenshot` / `task.step` /
  `daemon.exiting` / `schedule.fired`。WS 同时是会话的存在证明——连接即注册，断开即回收。

### DB 集中化：一个必须诚实标注的分期

让 daemon 独占 sqlite 连接是本次最大的正确性收益（消掉四进程同开一库）。但 worker 是**经 tapable hook 直连写库**的
（`new SqlitePlugin(getPublicDbFilePath()).apply(hooks)`），把写路径也搬到 HTTP 会牵动 `sqlite-plugin` 的 hook 契约与 CLI 链路。

因此分两步：**先把 UI 的读路径搬到 HTTP 并删掉 worker_threads 通道**（P4），worker 的写暂时保留直连并开启 WAL；
写路径收敛放到 P8 收尾。中间态是「一写多读 + WAL」，可接受但要写进 spec。

---

## 02 · 五项需求的落地设计

### ① daemon 空转自杀、单例锁、进程树退出传播

**空转判定**

`shouldExit = sessions === 0 && tasks === 0 && schedules === 0`，
其中 `schedules` 读自 `~/.geekgeekrun/config/schedules.json`（本次新增的概念，目前仓库里没有任何定时任务实现）。

两个宽限期把「刚启动」和「抖动」区分开：

- `GRACE_STARTUP_MS = 10_000` —— 被拉起后 10s 内不判空转，留给拉起方连上来的时间；
- `GRACE_IDLE_MS = 30_000` —— 最后一个会话断开后再等 30s，期间任何新连接都取消退出计时；
- 配置了定时任务则**永不**空转退出；`--keep-alive` 显式常驻（开发 / 服务化用）。

**首次启动这条路径要专门考虑**：首启协议未同意时 UI 走 `app.exit(0)`（`ipc/index.ts:pre-enter-setting-ui`），
而此时 daemon 已被 `launchDaemon()` 拉起且永远等不到会话——正是空转退出兜住的场景。

**单例锁**

`~/.geekgeekrun/run/daemon.lock` 用 `fs.open(path, 'wx')` 原子创建，内容 `{ pid, port, token, startedAt, version }`，权限 0600。四种情形：

1. 拿到锁 → 正常 listen，退出时删锁；
2. 没拿到 → 读锁文件 `GET /healthz` 探活，活着就复用它、自己 `exit(0)`（理由 `DAEMON_ALREADY_RUNNING`）；
3. 探活失败且 `pid` 不存在 → 陈旧锁，删除后带随机退避重试（上限 3 次，防惊群）；
4. 探活失败但 `pid` 存在 → 可能是 PID 复用，用 `startedAt` 与进程可执行名交叉核验后强制接管。

不拿端口当锁：端口要随机分配，且 Windows 上 TIME_WAIT 与占用情况不可靠。
UI 侧则保留 `requestSingleInstanceLock()`，但把第二实例的 `app.exit(0)` 换成
**`second-instance` 事件转发 argv** 给首实例——第 5 项需要这个能力。

**退出传播**

三条规则，实现方式各不相同：

- *daemon 死 → 全部后代死*：POSIX 下 `spawn(..., { detached: true })` 让每个 task 自成进程组，
  停止时 `process.kill(-pgid, SIGKILL)`；Windows 下用 Job Object（`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`），
  退化路径是 `taskkill /PID x /T /F`。浏览器由 worker 派生，天然落在同一组里。
- *task 停止 → 它的浏览器死*：先 graceful（WS 下发 `stop`，worker 关浏览器、上报退出原因），
  超时后杀整组。时限分两种：**用户主动停止 4s**（`USER_STOP_GRACE_MS`，有人在等按钮），
  **失能回收 8s**（`STOP_GRACE_MS` 默认值，没有人在等）。第三道兜底：浏览器的
  `--user-data-dir` 里嵌入 `taskId`，可按此匹配残杀。
- *会话断开 → 其名下 task 死*：现在的 `socketToWorkerIdSetMap` 已有雏形，正式化为 owner 模型；`detached` 的 task 不受影响。

worker 侧把「每秒轮询 ppid」换成**「WS 连接断开即自杀」**（更快、更准，且跨越了中间进程），ppid 轮询保留作兜底。

> ⚠️ **风险**：Windows Job Object 需要原生绑定或 `taskkill`；本机是 macOS，**这一条只能在 Windows 上验证**，
> 而仓库主开发平台恰好是 Windows。

### ② WebSocket EventHub + HTTP 数据面（Nest）

- **新包 `packages/daemon`**：NestJS 11 + `ws` adapter。`packages/pm` 保留一个薄壳（旧协议兼容层），P8 删除。
- **绑定与鉴权**：`127.0.0.1:0` 随机端口；bearer token 写在锁文件里；校验 `Origin` 与 `Host` 头防 DNS rebinding。
  UI 走浏览器形态后这条是硬要求，不是可选项。
- **端点**：`/api/tasks`、`/api/tasks/:id/exit-report`、`/api/schedules`、`/api/config/*`、
  `/api/records/*`（分页查询原样搬 `db/worker/index.ts` 的 TypeORM 逻辑）、`/api/runtimes`、`/healthz`。
- **渲染层解耦**：新增 `@geekgeekrun/client-sdk`，Electron 下由 preload 注入 endpoint + token，renderer 直接连 HTTP/WS。
  主进程从此只管窗口，不再当消息中转——这一步做完，UI 搬进浏览器就只剩「怎么分发 token」一个问题。
- **Runner 运行时**：`config/runtime.json`，`{ kind: 'electron' | 'node' | 'bun' | 'deno' | 'custom', path }`，
  默认 Electron `ELECTRON_RUN_AS_NODE=1`。daemon 负责探测（spawn `--version`）与校验，失败回退默认值。

> **前置由 ⑤ 承担**：worker 的 `app` / `dialog` 经「spawn 出独立 UI 进程」摘干净后（见 00 节与 ⑤），
> Runner 就是一段纯 Node 脚本，此处只剩运行时探测与配置本身。
> UI 进程不受影响——它永远由 Electron 承载，与 Runner 用什么运行时无关。

### ③ 退出原因取代退出码

新增 `packages/protocol`（共享 ESM + 类型），把两份 `AUTO_CHAT_ERROR_EXIT_CODE` 合并成一张注册表：

- `ExitReason = { code, message, detail?, restartable }`，`code` 是字符串（`LOGIN_STATUS_INVALID` 而不是 `82`）；
- worker 退出前 `POST /api/tasks/:id/exit-report`（HTTP 而非 WS，因为要 ack），然后统一 `process.exit(ok ? 0 : 1)`；
- daemon 以上报为准判定重启；**注册表里查不到的 code 一律视为可重启**（按需求）；
- 没有上报就死了（崩溃 / 被杀）→ 合成 `{ code: 'UNREPORTED_CRASH', restartable: true }`；
  用户主动停止 → `{ code: 'USER_STOPPED', restartable: false }`；
- 兼容期保留「旧数字码 → reason」映射，标 deprecated，随 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 一起在 P8 删除。

附带收益：错误可以带上下文（卡在哪个岗位、哪一步）直接呈现给 UI，不再是一个需要查表的数字。

### ④ MCP server + Skill

- **`packages/mcp-server`**：stdio MCP，纯 daemon API 客户端；启动时若 daemon 不在则拉起（复用与 UI 相同的 launcher）。
  它自身注册为一个会话，**进程退出 → 它启动的 task 默认停止**，除非显式 `detached: true`。
- **工具集**：`list_tasks` / `start_task` / `stop_task` / `get_task_status`（含最新截图）/
  `query_chat_records` / `query_job_library` / `get_config` / `update_config` /
  `list_schedules` / `upsert_schedule` / `tail_logs`。
- **安全边界（重要）**：BOSS cookie 与简历原文**不经 MCP 出口**，只暴露「是否有效 / 何时过期」。
  写类工具默认关闭，需 `--allow-write` 开启。这条要写成回归测试，不只是文档。
- **Skill**：`skills/geekgeekrun/SKILL.md`，讲清「先查状态再动作」「任务是长时运行的，用轮询而非阻塞等待」
  「不要把凭证读进上下文」。

### ⑤ 助手独立成 `--mode`，并成为 worker 的 UI 出口

目标模式：`browserAssistant`、`cookieAssistant`、`resumeEditor`、`llmConfig`、`readNoReplyLlmMock`，
外加一个**通用的 `messageBox`**（`commonJobConditionConfig` 顺手一起）。
`messageBox` 是本次新增的第六个模式——它是 `dialog.showMessageBox` 的替身，
让 worker 不必为了弹一句「未找到可用的浏览器」而把自己变成一个 Electron 应用。

- 把每个助手从 611 行的 `initIpc()` 里拆出来，成为 `features/<name>/{window,ipc,standalone}.ts`；
  `registerXxxIpc()` 幂等（先 `removeHandler` 再 `handle`），窗口 `closed` 时注销。
- `parent` / `modal` 从必填变可选——独立模式下没有 `mainWindow`。
- 独立模式生命周期：`app.whenReady()` → 建窗 → 窗口关闭 → 回传结果 → 上报退出原因 → 退出。不开设置窗。
- **结果回传两条路**：给发起方（worker）的，随挂起的 `POST /api/ui-requests` 响应返回；
  给旁观者（运行中的主 UI）的，经 EventHub 广播（如 `assistant.cookie.saved`）实时刷新。
- 重复启动同一 mode → 经 `second-instance` 转发 argv，聚焦已有窗口而非新起进程。
- 三类调用方共用同一套入口：用户手动启动、worker 请求、MCP 唤起——没有第二份实现。

---

## 03 · 阶段拆分

每一阶段都是一个可独立验证、可独立回滚的 OpenSpec 变更。
编号即依赖顺序：**P0 → P1 → {P2, P3, P4 可并行} → P5 → P6 → P7 → P8**。

| 阶段 | 内容 | 备注 |
|------|------|------|
| **P0** | **协议共享包**：新建 `packages/protocol`——退出原因注册表、事件名、DTO 类型。合并两份 exit-code 枚举，双向映射保持行为不变。 | 纯抽取 · 零行为变更 · 单测即可覆盖 |
| **P1** | **daemon 服务化**：Nest + HTTP + WS 起来，锁文件 / token / endpoint 发布就位，`/healthz` 可用。旧 JSONL socket 协议**并行保留**，此阶段不动任何调用方。 | 新增为主 · 双协议共存 · 可随时回滚 |
| **P2** | **生命周期与进程树**：owner 模型、进程组 / Job Object、graceful stop、空转退出、UI 单例 argv 转发。**本次重构风险最高的一段。** | 依赖 P1 · Windows 需单独验证 · E2E 进程计数是主要闸门 |
| **P3** | **退出原因迁移**：worker 上报 exit-report，daemon 按 reason 决定重启；旧数字码降级为兜底路径。 | 依赖 P0 + P1 · 与 P2 无冲突 |
| **P4** | **数据面搬到 HTTP**：删除 `worker_threads` DB 通道，UI 读路径走 HTTP；renderer 经 client-sdk 直连。worker 写路径暂留直连 + WAL。 | 依赖 P1 · 结果需与旧通道逐条比对 |
| **P5** | **助手 `--mode` 化 + worker 去 Electron 化**：拆 `initIpc()`，六个模式（五助手 + `messageBox`）各自独立启动；worker 的弹窗与助手调用全部改为经 daemon spawn 独立 UI 进程，worker 就此变成纯 Node 脚本。 | 依赖 P1 + P2 · **同时是 P6 的前置** · E2E 覆盖充分 |
| **P6** | **Runner 运行时可插拔**：worker 已无 Electron 依赖，此阶段只做 runtime 配置、探测与失败回退。 | 依赖 P5 · 难度随 P5 完成而大幅下降 |
| **P7** | **MCP server + Skill**：工具集、凭证脱敏、写权限开关、Skill 文档。 | 依赖 P1 + P2 + P4 |
| **P8** | **拆旧脚手架**：删旧 JSONL 协议、fd 3 握手、`_callbackUuid`、数字退出码兼容层；worker 写库收敛到 HTTP。 | 最后做 · 删代码为主 |

### 对应的 OpenSpec 变更

八个阶段已全部落成变更提案（`openspec/changes/`），可逐个 `/opsx:apply`：

| 阶段 | 变更名 |
|------|--------|
| P0 | `extract-shared-protocol-package` |
| P1 | `serve-daemon-over-http-and-ws` |
| P2 | `daemon-lifecycle-and-process-tree` |
| P3 | `report-exit-reason-over-eventhub` |
| P4 | `move-data-plane-to-http` |
| P5 | `standalone-assistant-modes` |
| P6 | `pluggable-runner-runtime` |
| P7 | `mcp-server-and-skill` |
| P8 | `retire-legacy-jsonl-protocol` |

另有一个不在原八阶段里、但依赖 P3 的变更：`pause-and-confirm-on-restart-loop`
——任务反复以同一原因短命失败时熔断、暂缓重启并征询用户。它补的是一个**现状就
存在**的缺口：`restartCount` 一直在累加却从不作为判据，重启延迟硬编码 2000ms 且
无上限，于是必然失败的任务会每 2 秒重启一次、永远。在本项目里这还意味着反复登录
与请求，会触发目标站点的风控。

进度：**P0–P8 全部实现并归档**（`extract-shared-protocol-package` 到
`retire-legacy-jsonl-protocol`，归档目录见 `openspec/changes/archive/`）。
P8 归档时故意保留了 sqlite-plugin 端点化与 legacyExitCode/GEEKGEEKRUND_NO_AUTO_RESTART
清理作为后续 change——`sqlite-plugin-via-daemon-endpoints` 已于 2026-09-02 归档，
两处兼容路径也已清掉。

蓝图阶段拆分外的 change 均已归档：`pause-and-confirm-on-restart-loop`（熔断）、
`migrate-read-no-reply-reminder` 与另两个 Playwright 迁移变更。

> **2026-10-24 更正：熔断与进程级退避已被移除。** 用户拍板「重试退避只保留在浏览器
> 进程启动这一层」，于是 `pause-and-confirm-on-restart-loop` 实现的 `RestartPolicy`
> （60s→30min 递增等待 + 熔断 + 征询）整体删除，worker 退出后回到**固定 2 秒重启**。
> 现在全仓唯一的退避是 `packages/utils/browser-launch-backoff.mjs`
> （5s→10s，**只作用于首轮初始化**：初始化测试页通过后不再退避）。3 次耗尽后**弹窗征询**：
> 「浏览器进程在 xx 秒内重启了 xx 次……是否继续运行？」，默认项带倒计时（时长即下一次退避的等待），
> 继续则清零重来，中止则以 `USER_REFUSED_CONTINUE` 终态退出。
> 上面那段「必然失败的任务会每 2 秒重启一次」的描述，又变回现状了——这是明知的取舍。
> `pause-and-confirm-on-restart-loop` 的落地口径也就此改为**浏览器启动级别**
> （归档目录的 proposal / design / spec / tasks 顶部都加了指向说明）。

#### 2026-09-27 收尾后的阶段状态

「归档」不等于「做到了」。2026-09 的一轮复核把 10 个归档变更的 tasks 逐条回到代码核实
（159 条中 **50 条确实没做**），因此阶段状态要分两栏看：

| 阶段 | 归档 | 实际可用性 |
|---|---|---|
| P0 协议包 / P1 服务化 / P3 退出原因 / P4 数据面 | ✅ | ✅ 实打实 |
| P2 生命周期与进程树 | ✅ | ⚠️ **owner 归属模型曾是死代码**——数据结构与单测都有、生产代码从不调用，且 UI 启动任务不传 owner。已于 2026-09-27 接通；**Windows 分支仍未验证**（见下） |
| P5 助手 `--mode` 化 | ✅ | ⚠️ 打包产物里助手窗口加载不到渲染页（`ERR_FILE_NOT_FOUND`），已修；E2E 由 42/9/3 转为 54/0/2（余 2 个是按平台跳过的 Windows 专项） |
| P6 运行时可插拔 | ✅ | ⚠️ **名义存在、实测跑不起来**：非 electron 运行时跑 worker 必 `ERR_REQUIRE_ESM`。已改为**在选择时就拒绝并给出原因**（含解除条件），而不是让任务崩了才知道 |
| P7 MCP | ✅ | ⚠️ 归档时 11 个工具里 **7 个指向不存在的端点**——它是**先于依赖**归档的。依赖（配置端点、调度端点）已于 2026-09-27 补齐，工具随之解封。**入口层另有三处阻断 bug（ESM `__dirname` / 锁文件路径 / 拉起路径），2026-10-25 修复（KI-30），并补了真实子进程 E2E 与 WS 会话回收（KI-12/KI-31/KI-32）** |
| P8 拆旧脚手架 | ✅ | ✅ 实打实 |

蓝图之外、2026-09-27 补齐的三项功能（均已归档）：
`daemon-config-api`（配置收敛到 HTTP）、`schedules-engine`（定时调度）、
`autostart-on-login`（开机自启）。

**唯一仍卡住的事**：`fix-block-set-dedup` 的 Windows 专项（`taskkill /T` 整树终止、
锁文件竞态）。macOS 上做不了，该变更因此标注「不具备合并条件」，**暂留 `changes/` 未归档**。
这也是 P2 风险评估里早就写明的那一条（见本节 P2 行的「Windows 需单独验证」）——
它从头到尾没被解决过，只是一直没人把它单独拎出来说。

完整的复核结论、十组待办的处置、以及收尾三条线，见
`docs/refactor-review-2026-09-07.md`（§四 待办清单、§八 收尾）。

归档时踩到的一条规律值得记下：**每归档一个阶段，后续阶段的 delta 就可能失效**。
MODIFIED 会整块替换 requirement，主 spec 里新增的 scenario 会让还没落地的 delta
「少了一条」而被校验器拒绝。P0 归档时波及 P2/P3/P8，P1 归档时波及 P2。这不是缺陷，
是这套工具的正常工作方式——但意味着 delta 必须在**临实施前**重取，而不是提前写好
就放着。P8 的 tasks 已把这条列为第 0 步。

**这条规律还有一个反面**，2026-09-27 才发现：归档**本身**也可能没做对。
`9c3da17`（归档 P5）把 delta **原样追加**到三份主 spec 末尾，而不是就地替换同名
requirement。openspec 只解析 `## Requirements` 段内的内容，delta 头会**截断**解析——
那三条 MODIFIED **从归档那天起就是不可见的**，validate / list / archive 一律看不到，
后续变更基于主 spec 重取 delta 会拿到被替换掉的旧版本。已修复。
根因是 delta 合并全靠手工、没有任何东西会在合错时告诉你：
**`openspec validate --specs --strict` 能拦住它，但没挂进 CI，所以没人跑。**

### 与在途 Playwright 迁移的关系：建议先做 P0–P2

当前分支 `pilot-playwright-migration` 上，`migrate-read-no-reply-reminder` 已提案未实现。
那个变更自己在 tasks 里标出的最大风险，正是「`browser.process().kill('SIGKILL')` 在 Playwright 没有等价 API，
换成 `close()` 后残留进程会随轮次累积」。

**P2 的进程组清理恰好是这个问题的正解**——先把 P0–P2 落地，Playwright 迁移就不必再依赖进程句柄，
清理由 daemon 统一兜底。反过来先迁 Playwright 再改 infra，等于让一个已知的清理缺口多存活一个迭代。

→ **已按此执行**：先落 infra，再迁登录链路与已读不回催单；自动开聊核心脚本仍留在
Puppeteer（见 §05 第 4 条）。

---

## 04 · 测试用例草案

沿用现有分层：Vitest 单测（`node` / `happy-dom` 双 project）
+ 起真实进程的集成测试（仿 `packages/pm/daemon.test.js`，用傀儡进程而非真实 BOSS）
+ Playwright E2E。

隔离铁律不变：不触真实站点、不出网、不碰用户真实 `~/.geekgeekrun`。

### 单元测试 · Vitest

| ID | 用例 | 断言要点 | 阶段 |
|----|------|----------|------|
| U-01 | 退出原因注册表：未登记 code | `isRestartable('WHATEVER_NEW')` 为 `true` | P0 |
| U-02 | 退出原因注册表：终态 code | `LOGIN_STATUS_INVALID` / `PUPPETEER_IS_NOT_EXECUTABLE` / `LLM_UNAVAILABLE` 均不可重启 | P0 |
| U-03 | 旧数字码双向映射 | 81–86 与字符串 code 一一对应，且覆盖两份旧枚举的并集 | P0 |
| U-04 | 空转判定器（纯函数 + fake timers） | sessions/tasks/schedules 的 8 种组合矩阵，只有全零判退出 | P2 |
| U-05 | 启动宽限期 | 启动后 9.9s 全零不退出，10.1s 后进入退出计时 | P2 |
| U-06 | 空转计时可被取消 | 末个会话断开后第 20s 新会话接入 → 退出计时取消，40s 时仍存活 | P2 |
| U-07 | 有定时任务时永不空转退出 | `schedules.length > 0` 时判定恒为 false | P2 |
| U-08 | 锁文件：陈旧锁识别 | pid 不存在 → 判定可接管；pid 存在但 `startedAt` 不符 → 判定 PID 复用 | P2 |
| U-09 | owner 归属解析 | 会话关闭时正确收集其名下 task；`detached` 不在集合内 | P2 |
| U-10 | 运行时解析器 | 配置路径不存在 → 回退 Electron；`--version` 输出解析正确 | P6 |
| U-11 | 助手 IPC 注册幂等 | 连续注册两次同一 channel 不抛 `Attempted to register a second handler` | P5 |
| U-12 | worker 无 Electron 依赖 | 静态扫描三个 worker 入口及其传递依赖，断言不出现 `from 'electron'` | P5 |
| U-13 | `messageBox` 选项序列化 | `showMessageBox` 的 `type` / `message` / `detail` / `buttons` 往返 JSON 后语义不变 | P5 |

### 集成测试 · 真实 daemon 进程 + 傀儡 worker

| ID | 用例 | 断言要点 | 阶段 |
|----|------|----------|------|
| I-01 | 空转自杀 | 无参启动、无人连接 → 宽限期后自行退出，退出码 0，锁文件被清理 | P2 |
| I-02 | 会话保活 | 启动后立刻接入 WS → 超过宽限期仍存活；断开后经 `GRACE_IDLE_MS` 退出 | P2 |
| I-03 | 并发单例 | 同时 spawn 3 个 daemon → 恰好 1 个存活，另 2 个 exit 0，三者读到同一 port | P2 |
| I-04 | 硬杀后立即重启 | `SIGKILL` daemon 后马上再起 → 能接管陈旧锁并成功 listen | P2 |
| I-05 | 进程组连坐 | 傀儡 task 再 fork 一个孙子进程；`stop` 后 2s 内父与孙子皆消失（按 pgid 查） | P2 |
| I-06 | daemon 死 → 全员死 | `SIGKILL` daemon → 所有 task 及后代在 3s 内归零 | P2 |
| I-07 | 会话断开回收 | 会话关闭 → 其名下 task 消失；同时存在的 `detached` task 存活 | P2 |
| I-08 | graceful → 强杀升级 | 傀儡故意忽略 `stop` → 8s 后被整组强杀，daemon 记 `USER_STOPPED` | P2 |
| I-09 | 退出原因：终态不重启 | 傀儡上报 `LOGIN_STATUS_INVALID` 后 exit(1) → 不重启 | P3 |
| I-10 | 退出原因：未知可重启 | 上报 `SOMETHING_NEW` → 重启，`restartCount` 递增 | P3 |
| I-11 | 无上报崩溃 | 直接 exit(1) 不上报 → 合成 `UNREPORTED_CRASH` 并重启 | P3 |
| I-12 | singletonKey 幂等 | 同 key 重复 `start` → 返回既有 taskId，不新起进程 | P2 |
| I-13 | 停止抢跑竞态 | `stop` 先于 `start` 到达 → 启动被取消并补发 `task.exited`（现有 `daemon.test.js` 已覆盖，需迁移到新协议） | P2 |
| I-14 | HTTP 鉴权 | 无 token → 401；错误 `Origin` → 403；非回环地址 → 拒绝连接 | P1 |
| I-15 | DB 查询等价性 | 同一 fixture 库，HTTP 分页结果与旧 worker_threads 通道逐字段一致 | P4 |
| I-16 | MCP 凭证不外泄 | 遍历全部工具输出，断言不含 cookie 值与简历正文 | P7 |
| I-17 | MCP 会话回收 | MCP 进程退出 → 它起的非 detached task 停止 | P7 |
| I-18 | UI 请求挂起与回传 | 傀儡 worker `POST /api/ui-requests` → 请求挂起直到 UI 进程退出，用户选择原样返回 | P5 |
| I-19 | UI 进程受同一套清理 | 强杀请求方 worker → 它唤起的 UI 进程一并退出，不留孤儿窗口 | P5 |
| I-20 | UI 请求方先死 | UI 进程还开着时 worker 就退出 → 挂起的请求被 daemon 以 `REQUESTER_GONE` 收尾，窗口关闭 | P5 |

### E2E · Playwright + Electron

| ID | 用例 | 断言要点 | 阶段 |
|----|------|----------|------|
| E-01 | 现有 43 条回归 | 全绿，且跑完 0 残留进程（现在靠 `globalTeardown` 兜底，之后应当兜不到东西） | 全程 |
| E-02 | 关掉全部窗口 → daemon 退出 | 宽限期后应用相关进程计数归零，无需外部清扫 | P2 |
| E-03 | 运行中关 UI | 任务与 Chromium 一并退出（复用 `countProcessesByExe`） | P2 |
| E-04 | 助手独立启动 | `--mode=cookieAssistant` → 只出该窗口、无主窗；关窗后进程退出 | P5 |
| E-05 | 助手重复启动 | 再次以同 mode 启动 → 不新增进程，原窗口获得焦点 | P5 |
| E-06 | 首启未同意协议 | UI `exit(0)` 后，被它拉起的 daemon 在宽限期后自行退出 | P2 |
| E-07 | 数据页读取 | 开聊记录 / 岗位库 / 公司库经 HTTP 渲染，分页与排序与迁移前一致 | P4 |
| E-08 | worker 弹窗走独立进程 | 构造「无可用浏览器」→ 弹出的是独立 `--mode=messageBox` 进程，worker 自身不创建任何窗口 | P5 |
| E-09 | worker 唤起助手 | cookie 失效路径下弹出独立 `--mode=cookieAssistant` 进程；保存后 worker 拿到结果继续运行 | P5 |

### 能验证什么、不能验证什么

- ✅ **可在本机（macOS）跑**：U-01 ~ U-11、I-01 ~ I-17 全部——它们只依赖 Node、临时目录与傀儡进程，
  不需要 Electron 或图形环境。
- ⚠️ **需 Windows**：I-05 / I-06 / I-08 的 **Job Object 分支**。macOS 上跑的是 POSIX 进程组分支；
  Windows 分支必须在 Windows 上另跑一遍，否则等于没测。
- ⚠️ **需图形环境**：全部 E-xx，且前置 `pnpm --filter geekgeekrun-ui build:unpack`。
- 覆盖率门槛（可测范围行覆盖率 ≥80%）在每个阶段都要保持；新增的 `packages/daemon` 属于可测范围，
  **不进 `coverage.exclude`**。

---

## 05 · 需要拍板的四件事 —— 四条均已落定

原文保留在每条的首段，落定结果附在后面。

1. **UI 终局形态。** 上面按「Electron 继续承载窗口，renderer 改走 HTTP/WS」设计——这条路径下浏览器化是自然结果而非重写。
   若想要的是「Electron 只剩运行时、UI 完全跑在系统浏览器」，那么 token 分发、深链唤起、
   窗口级 API（文件选择、置顶）都需要另设方案，P4 的体量会显著变大。

   → **按原设计走**。renderer 经 `packages/client-sdk` 直连守护进程（P4 已落地），
   Electron 继续承载窗口。浏览器化没有被排除，但也没有被推进。

2. **worker 写库何时收敛。** 现放在 P8，中间态是「worker 直连写 + WAL，daemon 独占读」。
   若希望一步到位，P4 要连 `sqlite-plugin` 的 tapable hook 契约一起改，CLI 链路也会被牵动。

   → **已收敛**（`sqlite-plugin-via-daemon-endpoints`，2026-09-02 归档）。
   中间态结束。实现上有一处**比设计更好的偏离**：客户端从**锁文件**而非环境变量读
   port/token——守护进程重启后端口与令牌会变，环境变量会拿到旧值。
   但有一处缺口未补：**落库失败的处置策略从未定过**，客户端失败即抛异常、沿 hook 链冒泡
   （KI-11）。

3. **定时任务的调度语义。** 「有定时任务就不空转退出」这条规则依赖一个目前不存在的模块。
   需要确认：cron 表达式还是固定间隔？错过的窗口要补跑吗？开机自启是否随之要做？

   → **三问三答，均已实现**（`schedules-engine` + `autostart-on-login`，2026-09-27 归档）：
   **固定间隔**（cron 对普通用户太复杂，还要引依赖）；**错过不补跑**（补跑语义难以自洽——
   关机三天要补七十二次？）；**开机自启要做**，且走「界面自启 → 守护进程随之拉起」这条路，
   零额外基础设施（守护进程独立化留作后续）。
   另有一条实现上的硬性顺序：**先把 `nextRunAt` 推到下一个窗口，再去 spawn**——
   反过来的话启动稍慢就会让同一条在下一轮再次命中，变成连续启动。

4. **与 Playwright 迁移的先后。** 建议先 P0–P2 再迁 Playwright（理由见上）。
   若倾向先迁完，P2 需要额外补一层「按 `user-data-dir` 匹配残杀」的兜底，因为那期间没有进程组保护。

   → **按建议走：先 infra 后迁移**。登录链路与已读不回催单已迁到 Playwright；
   **自动开聊核心脚本仍是 Puppeteer**，这是有意的——它是最大的一块，且其清理已由
   P2 的进程组兜底，不急。

---

## 06 · 现在停在哪、从哪能回滚

- **停点**：一切新旧并存的通道都已拆完，不存在「改了一半」的中间态。
  工作树 clean，门槛全绿（类型棘轮 117/117 · 1507 单测 · Lines 82.40%）。
- **唯一未完成**：Windows 专项（见 §03 收尾状态）。它**不阻塞任何已完成的东西**——
  POSIX 分支已验证，Windows 分支只是没跑过。续作入口写在
  `openspec/changes/fix-block-set-dedup/tasks.md` 的 4.9。
- **回滚粒度**：每个阶段一个归档变更，提案 / 实现 / 归档各自独立提交，
  可按提交逐个 revert。2026-09 的复核与收尾同样分组提交（十组 + 收尾三条线）。
- **下一步的候选**（按值得做的顺序，均记在 `openspec/KNOWN-ISSUES.md`）：
  KI-11 落库失败处置策略 · KI-14 写入端点归属校验 · KI-15 依赖下载数字码 ·
  KI-16 十份主 spec 的 TBD Purpose。

---

*本文已非规划稿：P0–P8 与三项补充功能均已实现并归档。*
*它现在的用途是「命令算不出来的那部分」——阶段划分、为什么卡住、从哪能回滚。*
