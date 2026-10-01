# geekgeekrund 重构 · 代码侧复核与评审（2026-09-07）

> 本文档的结论**全部来自当前工作树的源码与实测**，不采信 `docs/` 与 `openspec/` 里的
> 完成度自述。凡与既有文档冲突处，以本文为准，并在条目里注明冲突点。
>
> - 核实基线：`9e9eb85`（分支 `feature/standalone-assistant-modes`，工作树 clean）
> - 核实环境：macOS（darwin 25.3.0）、Node **v24.13.0**（注意：`volta.node` 钉的是 v20.16.0）
> - 核实手段：`pnpm test:unit` / `pnpm test:coverage` 实跑；`openspec list`；
>   起真实 daemon（`packages/daemon/dist/index.js`）逐个 HTTP 端点探测；全仓 grep 消费方
> - **未覆盖**：`pnpm test:e2e`（需 `build:unpack` + 桌面环境）；Windows 专项（`taskkill`
>   / 命名管道 / Job Object）在 macOS 上无法验证

> ---
>
> **📌 当前状态（2026-09-27 收尾后）** —— 本文以下各节保留评审当时的原始判断，
> 处理结果以各条目的 ✅ 标注与 **§八** 为准。一句话：
> **待办清单十组全清、蓝图三项功能全部落地并归档、10 个归档变更的台账已逐条回填核实。
> 整份文档只剩一项未完成——Windows 专项（需 Windows 机器）。**

---

## 〇 · 本次评审的覆盖面（重要：本文**不是**穷尽审计）

后续按本文处理时请先看清这一节 —— 「文档里没有」不等于「代码里没问题」。

### 评审方法：状态审查，**不是**区间 diff 审查

本文**没有**逐文件过 `c4ebdb0..c6edbfc`（重构区间）的 diff。用的是「读当前形态 +
系统性符号扫描 + 实跑实探」，因此：

| | |
|---|---|
| 重构区间跨度 | 177 commits · 528 files · +49881 / −3923 |
| 其中生产源码文件（去测试/e2e/lock） | **186** |
| 首轮（§三）逐行或抽段读过的 | **19**（约 10%） |
| 追加的 diff-scoped 审查（§五，三个批次） | 覆盖全部 12 个 `D`/`R` 文件、64 个 `M` 文件中的高风险项、以及 115 个 `A` 文件中 daemon 侧全部核心模块 |

两个直接后果，看本文时要记住：

1. **每条发现都有实证，但不是从「这次改了什么」推出来的**，而是从「现在什么是坏的」
   推出来的。所以本文**不区分**问题是本轮重构引入的、还是更早就存在的 ——
   例如 F1 的 `POST /api/sessions`，未考证它在 P1 之前是否存在过。
2. 未读的 167 个变更文件（`ui` 68 · `daemon` 48 · `sqlite-plugin` 23 · `utils` 9 …）
   只被覆盖率报表扫过「有没有测试」，**没有被扫过逻辑对不对**。

「这轮重构究竟改坏了什么」这个角度的答案见 **§五**（已补做，三个批次，产出 D1–D15）——
其中 D10（UI 构建失败）与 D1（自动开聊脚本无法加载）都是 §三 的状态审查**看不到**的，
因为前者只在编译时暴露、后者所在文件被 `coverage.exclude` 排除。这两种方法互补，缺一不可。

**已逐行读过并据此下判断的文件**

- 工装：`vitest.config.ts`、`scripts/verify-p5-worker-clean.mjs`（并实跑）
- daemon：`sessions/{sessions.controller,session-registry}.ts`、`events/events-server.ts`、
  `shared/{state,task-model,process-group}.js`、`data/{records.controller,queries}.ts`、
  `tasks/tasks.controller.ts`
- mcp-server：`redactor.ts`、`tools/index.ts`、`daemon-client.ts`（端点部分）
- ui/main：`index.ts`、`flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts`、`features/run-common.ts`
- 抽读：`tasks/task-manager.service.ts`（owner 解析与 workerInfo 装配两段）、
  `flow/OPEN_SETTING_WINDOW/index.ts`（daemon 注册段）、`mcp-integration.test.ts`、
  `run-common.test.ts`、`service.test.ts`（头部）

**系统性扫过（因此这两类问题可视为已穷尽）**

- daemon 全部 HTTP 端点 vs 两个客户端（`connect-to-daemon` 8 条 type 映射、
  `mcp-server/daemon-client` 12 个方法）的**契约对齐** —— F1/F2 由此而来
- `ownership` / `takeAllOwnedBy` / `userProcessClients` 等符号的**全仓消费方** —— F3/F10-a 由此而来
- 覆盖率报表全量低分文件

**本次**未**审阅的代码（下一轮的候选面）**

| 区域 | 备注 |
|---|---|
| `packages/geek-auto-start-chat-with-boss/index.mjs` | ~3600 行 BOSS 主脚本，KNOWN-ISSUES 的 KI-2/7/8 都在这里；coverage 排除项 |
| `daemon/src/ui/ui-requests.service.ts` | 13KB，P5 的 spawn/复用/focus 核心，只在单测日志里见到其行为 |
| `daemon/src/runtime/**` | 锁文件、空转自杀、runtime 探测、`process-identity.ts`（0% 覆盖） |
| `daemon/src/utils/parser.ts` | 5.55% 覆盖，未读 |
| `daemon/src/auth/authorize.ts` | 只看了覆盖数字（98%），未读实现 —— **安全边界，建议下一轮优先** |
| RestartPolicy 熔断状态机（`1680652`） | 未读 |
| `packages/{protocol,client-sdk,utils,sqlite-plugin,laodeng,dingtalk-plugin}` | 未读 |
| `packages/ui/src/main/features/*/**` 的实现 | 只知其 0% 覆盖，未读内容（F9 是覆盖率结论，不是逻辑结论） |
| `packages/ui/src/renderer/**` | 未读 |
| `e2e/**` | 未读、未跑 |

**因此 F1–F10 是「已核实存在的问题」，不是「问题的全集」。**

---


## 一 · 重构进度（代码核实）

### 1.1 阶段总览

蓝图 `docs/geekgeekrund-refactor-blueprint.md` 的 P0–P8 九个阶段，**OpenSpec 变更均已归档**，
且源码侧能找到对应实现：

| 阶段 | OpenSpec 变更 | 归档 | 源码证据 |
|----|----|----|----|
| P0 | `extract-shared-protocol-package` | ✅ 2026-08-29 | `packages/protocol/` |
| P1 | `serve-daemon-over-http-and-ws` | ✅ 2026-08-29 | `packages/daemon/src/{index.ts,events/,auth/,health/}` |
| P2 | `daemon-lifecycle-and-process-tree` | ✅ 2026-08-30 | `shared/{task-model,process-group,state}.js`、`runtime/lock-file` |
| P3 | `report-exit-reason-over-eventhub` | ✅ 2026-08-30 | `tasks/exit-report.controller.ts`、`utils/exit-report.mjs` |
| P4 | `move-data-plane-to-http` | ✅ 2026-08-30 | `data/{records.controller,queries}.ts`、`packages/client-sdk/` |
| P5 | `standalone-assistant-modes` | ✅ 2026-08-30 | `ui/src/main/features/<name>/{window,ipc,standalone}.ts` ×6、`ui/src/main/index.ts` 的 `--mode` 路由 |
| P6 | `pluggable-runner-runtime` | ✅ 2026-09-01 | `daemon/src/runtime/runtimes.controller.ts` + runtime 解析 |
| P7 | `mcp-server-and-skill` | ✅ 2026-09-01 | `packages/mcp-server/` |
| P8 | `retire-legacy-jsonl-protocol` + `retire-run-core-and-legacy-layer` | ✅ 2026-09-01 / 09-02 | `packages/pm`、`packages/run-core-*` 已无源码 |

另有 4 个非蓝图变更也已归档：Playwright 迁移试点、`migrate-launch-boss-site`、
`migrate-login-launcher-to-playwright`、`migrate-read-no-reply-reminder`、
`sqlite-plugin-via-daemon-endpoints`、`pause-and-confirm-on-restart-loop`、
`configurable-runtime-dir-via-env`、`fix-test-tooling-portability`。

### 1.2 剩余在途（均刚立项，几乎未动工）—— ✅ **2026-09-27 已全部落地并归档**

评审当时：

```
daemon-config-api      3/17 tasks
schedules-engine       3/19 tasks
autostart-on-login     1/9  tasks
```

这三项由 `c6edbfc` 一次性立项，勾掉的都是「读现状 / 写 delta」这类计划性任务，
**没有任何运行时代码落地**（已 grep 确认：daemon 无 config / schedules / logs 控制器）。

**现在**：三项均已实现、补齐 delta、归档（见 §八 之 三）。顺带发现并修掉了一个
它们自身的规范问题——三者建起来时都带 `skip_specs: true`，也就是**归档后主 spec 里
查不到这三块能力**；补了 5 份 delta 才归档。

### 1.3 结论：进度是「骨架已换完，两块肉还没长上」

真实达成的是：**旧 JSONL + worker_threads 双通道已彻底拆除，换成 daemon 的
HTTP + WebSocket 单一底座**，且 `pm` / `run-core-*` 两个旧脚手架包已删空。这部分是实的。

但有两处**已归档阶段的核心承诺，在代码里并未真正生效**（详见 §3 的 F1/F3/F4）：

- P2 的「owner 消失 ⇒ 其名下 task 全部停止」不变式：数据结构建好且有单测，
  **生产代码从未调用**，且 UI 侧启动任务根本不传 `owner`。
- P7 的 MCP 工具集：11 个工具里 **7 个指向不存在的 daemon 端点**，其中 5 个要等
  `daemon-config-api` / `schedules-engine` 落地才有对端 —— 也就是说 P7 是**先于依赖**归档的。

因此「进度」这个问题有两个答案，都要说：
**按阶段数算 9/9 + 0/3；按可用功能算，主流程有一处 P0 级阻断（F1），MCP 面只有 4/11 可用。**

---

## 二 · 验收门槛实测（CLAUDE.md 定义的四条）

| 门槛 | 结果 | 说明 |
|----|----|----|
| `openspec validate --strict` | 未跑（三个在途变更尚在计划期） | — |
| `pnpm test:unit` | ✅ **99 文件 / 911 用例全绿**，17.5s | 输出里有 `UiRequestsService` 的大量 DEBUG 日志噪音（含一条 `child error: spawn ENOENT`，属预期用例） |
| `pnpm test:coverage` | 初次核实 ❌ 红（73.23%）→ 现 ✅ **绿（80.6%）** | 门槛 80% 未下调；见 C 组 |
| `pnpm test:e2e` | ⚠️ 已解除阻塞，仍未跑 | 构建已修复（见下），但需桌面环境 |

**门槛之外、但同属 CLAUDE.md「常用命令」的两条**（初次核实时均为红，由 D10 引起）：

| 命令 | 初次核实 | 修复后（G 组） | 说明 |
|----|----|----|----|
| `pnpm --filter geekgeekrun-ui build` | ❌ `Exit status 1` | ✅ **绿** | 见 G 组：D10 语法错误 + D1 缺失模块 + D16 文件被清空，三处都挡着构建 |
| `pnpm --filter geekgeekrun-ui typecheck` | ❌ `Exit status 2`（语法错误） | ⚠️ 语法错误已清零，仍有 **131 个类型错误** | **经核实是历史遗留**：`tsconfig` 自 `c4ebdb0` 起未改，且其中 8 个报错文件与 `c4ebdb0` **逐字相同**（26 处）。不在本轮重构引入范围，已用棘轮锁住不再增加（见 H 组） |

初次核实时 **四条验收门槛只有一条绿**。G 组修完后构建恢复，`test:e2e` 的阻塞已解除。
`test:unit` 当初之所以能全绿，是因为它碰不到那个编译不过的文件——详见 D10。

**九组全部完成后的现状**（2026-09-27）：

| 门槛 / 命令 | 结果 |
|---|---|
| `pnpm test:unit` | ✅ **1003 例全绿**（初次核实 911，新增 92 例全部来自本轮补的回归/契约测试） |
| `pnpm test:coverage` | ✅ **绿**，Lines **80.6%**（门槛 80% 未下调） |
| `pnpm --filter geekgeekrun-ui build` | ✅ 绿 |
| `pnpm --filter geekgeekrun-ui typecheck` | ⚠️ 仍有 131 个**历史**类型错误，已由棘轮锁住不增 |
| `pnpm verify:modules` / `verify:worker-clean` / `verify:typecheck-ratchet` | ✅ 绿 |
| `openspec validate <change> --strict` | ✅ 本轮 7 个变更全通过 |
| `pnpm test:e2e` | ✅ **54 passed / 0 failed / 2 skipped**（首次跑通时为 42/9/3）。余下 2 个是真正的 Windows 专项，已改为按平台条件跳过 |

覆盖率明细（低于 50% 的 include 范围内文件）：

| 文件 | 行覆盖 |
|----|----|
| `daemon/src/tasks/task-manager.service.ts` | **8.69%** |
| `daemon/src/tasks/tasks.controller.ts` | 10% |
| `daemon/src/utils/parser.ts` | 5.55% |
| `daemon/src/ui/ui-requests.controller.ts` | 16.66% |
| `daemon/src/data/persistence-write.service.ts` | 18.42% |
| `daemon/src/data/records.controller.ts` | 34.61% |
| `daemon/src/runtime/process-identity.ts` | 0% |
| `ui/src/main/features/*/{ipc,standalone,window}.ts`（6 组 × 3 = 18 个文件） | **全部 0%** |
| `ui/src/main/utils/{runtime-dir,stdin-focus,relaunch-args}.ts` | 0% |
| `ui/src/renderer/src/router/index.ts` | 22.58% |

**这不是「差一点」——是 P5/P7 两阶段新增的代码基本没有单测，且 daemon 最要命的
`task-manager.service.ts` 的覆盖数字是假的**（原因见 F6）。

---

## 三 · 评审发现

严重度：🔴 P0 阻断主流程 · 🟠 P1 功能失效/契约破裂 · 🟡 P2 工程质量风险 · 🟢 P3 整洁度

### 🔴 F1 · `POST /api/sessions` 不存在，UI 启动任务链路在第一步就抛错

- **位置**
  - 发送侧：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/connect-to-daemon.ts:198`
    （`case 'user-process-register': return { method: 'POST', url: \`${baseUrl}/api/sessions\` }`）
  - 接收侧：`packages/daemon/src/sessions/sessions.controller.ts` —— **只有 `@Get()`**，无 `@Post`
  - 调用点：`packages/ui/src/main/features/run-common.ts:8`、
    `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/index.ts:107`，两处都是 `needCallback: true`
- **实测证据**（起真实 daemon 探测）：

  ```
  404  POST  /api/sessions
  ```
- **影响**：`sendToDaemon` 在 `!res.ok` 时抛错，而 `needCallback: true` 会把错误**继续抛给调用方**：
  - `runCommon()` 在第一个 `await` 就 reject ⇒ 后面的 `get-status` / `createRunRecord` /
    **`start-worker` 全部不会执行** ⇒ 点「运行」不启动任何任务。
  - 两处调用点（`index.ts:124/133` 的 async IIFE、`OPEN_SETTING_WINDOW/index.ts:98` 的
    `whenReadyPromise.then`）**都没有 `.catch`** ⇒ unhandled rejection；按 Node 15+ 默认
    模式最坏是主进程崩溃。
- **为什么测试没拦住**：`packages/ui/src/main/features/run-common.test.ts:6` 把整个
  `connect-to-daemon` 模块 `vi.mock` 掉了，`sendToDaemon` 是替身 —— 断言的是「用什么参数调了它」，
  而不是「对端存不存在」。这是典型的 mock 形状盲区。
- **修复方向**：二选一，**不要两边都改**。
  - (a) daemon 补 `@Post()` 建会话（推荐，因为 F3 的 owner 回收也需要一个「会话身份」句柄）；
  - (b) 若会话身份就是 WS 连接、HTTP 侧无需登记，则删掉 `user-process-register` 这条映射
    与两个调用点。
  - 无论哪条，都要补一条**不 mock 传输层**的契约测试（见 T-1）。

### 🟠 F2 · MCP server 11 个工具里 7 个打不通

- **位置**：`packages/mcp-server/src/daemon-client.ts:158-182`、`packages/mcp-server/src/tools/index.ts`
- **实测证据**：

  ```
  404  GET   /api/config              → get_config
  404  POST  /api/config              → update_config
  404  GET   /api/schedules           → list_schedules
  404  GET   /api/logs/tail?lines=10  → tail_logs
  404  GET   /api/records/chat_records → query_chat_records
  404  GET   /api/records/job_library  → query_job_library
  200  GET   /api/tasks                → list_tasks / get_task_status / start_task / stop_task ✅
  ```
- **两类根因，要分开处理**：
  1. **对端整体不存在**（config / schedules / logs 三组、5 个工具）——等
     `daemon-config-api` 与 `schedules-engine` 落地。P7 归档早于它的依赖，属流程问题。
  2. **查询名写错**（2 个工具，可以立刻修）：`daemon/src/data/queries.ts:46` 的
     `QUERY_SPECS` 合法名是
     `autoStartChatRecord` / `markAsNotSuitRecord` / `jobLibrary` / `companyLibrary` / `bossLibrary`；
     MCP 传的是 `chat_records` / `job_library`，命中 `NotFoundException('UNKNOWN_RECORD_QUERY')`。
  3. 另有一条未被工具暴露但同样错的：`daemon-client.ts:162` 用 `/api/records/job/:id`，
     实际路由是 `records.controller.ts:34` 的 `job-history/:encryptJobId`。
- **影响**：接了这个 MCP server 的客户端，`listTools` 会拿到 11 个工具描述，其中 7 个一调就
  `Error: ...`。对 LLM 使用者而言这比「工具不存在」更糟 —— 它会反复重试并据此编造结论。
- **为什么测试没拦住**：`mcp-integration.test.ts` 只跑 tasks 相关端点（3.4 回收、3.5 auto-launch），
  从未遍历工具清单。`redactor.ts:7` 注释里承诺的「回归测试将遍历全部工具输出」**没有实现**。
- **修复方向**：
  - 立刻修 2+1 处路径/名字错配；
  - 未落地的 5 个工具**在 `writeEnabled` 之外再加一道特性开关**，或直接从
    `READ_TOOL_NAMES` / `WRITE_TOOL_NAMES` 摘掉，等对端就绪再挂回来 —— 宁可少一个工具，
    不要留一个会骗人的工具；
  - 补 T-2：遍历 `ALL_TOOL_NAMES`，对真实 daemon 逐个调用，断言不返回 `Error:` 前缀。

### 🟠 F3 · owner 归属模型是死代码：`takeAllOwnedBy` 无人调用

- **位置**：`packages/daemon/src/shared/task-model.js:118-138`（`ownerOf` / `tasksOwnedBy` /
  `takeAllOwnedBy` / `sessionOwner`）
- **证据**：全仓 grep 这四个符号，**生产代码 0 处消费**，命中的全是
  `shared/task-model.test.js`。写侧只有 `task-manager.service.ts:353` 的 `assign` 与 `:251` 的 `release`。
- **对照**：`events/events-server.ts` 的 `socket.on('close')` 只做 `sessions.remove(sessionId)` ——
  **没有回收该会话名下的 task**。而 `task-model.js:16` 的文档写的是
  「不变式是『owner 消失 ⇒ 其名下 task 全部停止』」。
- **影响**：P2 的招牌不变式在生产里不成立。GUI 崩掉 / 被强杀后，它拉起的 worker 及其
  Chromium 进程树只能靠 worker 自己的失联自杀兜底；一旦那条兜底也失效（见 F5），就是残留进程。
- **修复方向**：在 WS `close`（以及心跳判死那条 `terminate()` 分支，注意**两处都要**）里
  `takeAllOwnedBy(sessionOwner(sessionId))` 并逐个 `stopTask`。同时补一条集成测试：
  断开 WS ⇒ 该会话的非 persistent 任务在 N 秒内消失，detached 任务仍在。

### 🟠 F4 · UI 侧启动任务从不传 `owner`，全部落到 `detached`

- **位置**：`connect-to-daemon.ts:203-216`（`start-worker` 映射的 body 只有
  `{ workerId, command, args, env }`）→ `task-manager.service.ts:190`（`owner ?? 'detached'`）
- **影响**：即使 F3 修好，UI 这条**主**路径的任务依然不归属任何会话，回收逻辑仍然照不到。
  换句话说 F3 和 F4 必须一起修，单修任何一个都不产生用户可见的行为变化。
- **修复方向**：`start-worker` 映射带上 `owner`（由 F1 决定的会话身份得来）与
  `persistent`；UI 里「常驻运行」的语义显式化。

### 🟡 F5 · 第三道兜底 `killProcessesMatching(taskId)` 对主流程基本失效

- **位置**：`packages/daemon/src/shared/process-group.js:169-215`
- **问题**：该函数按**命令行**匹配 marker（`ps -A -o pid=,command=` 后 `line.includes(marker)`），
  但 `taskId` 只以**环境变量** `GEEKGEEKRUND_TASK_ID` 注入（`task-manager.service.ts:214`），
  `ps` 的 `command=` 看不到 env。全仓只有
  `launch-bosszhipin-login-page-with-preload-extension/init-browser.mjs:141-144`
  把 taskId 拼进了 `--user-data-dir` 路径 —— 也就是**只有登录采集这一条流程**的浏览器可被匹配到。
- **影响**：自动开聊 / 已读不回提醒两条主流程的 Chromium 残骸，这道兜底捞不到。
  日常靠 `killTree` 的进程组终止已经够用，所以这是「兜底比看起来薄」而非当下故障。
- **修复方向**：要么让所有 worker 把 taskId 拼进浏览器 `--user-data-dir`（与登录流程对齐），
  要么把 marker 也写进 worker 自己的 argv；顺手在 `process-group.test.js` 里加一条
  「marker 真的出现在被派生进程的 command line 里」的断言，否则这条兜底会再次悄悄退化。

### 🟡 F6 · `task-manager.service.ts` 的覆盖率数字是假的：测试跑在 `dist/` 上

- **证据**：`packages/mcp-server/src/mcp-integration.test.ts:15`
  `import { bootstrapDaemonService } from '@geekgeekrun/daemon'` —— 走包名解析到
  `packages/daemon/dist/index.js`，与 `daemon/src/service.test.ts:7` 的 `from './index.js'`
  （vite 解析到 `.ts`）是**两个模块实例**。前者的执行不计入 `src/` 覆盖，于是
  `task-manager.service.ts` 显示 8.69%。
- **两个后果，第二个更严重**：
  1. 覆盖率报表对 daemon 失真（这正是 `vitest.config.ts` 里给 `pm/state.js` 写的那段
     「两个模块实例把覆盖率稀释」注释所描述的坑，在 daemon 上又踩了一次）。
  2. **`pnpm test:unit` 不会重建 daemon**（只有 `pnpm start` 里有
     `--filter @geekgeekrun/daemon build`）。改完 `src/` 直接跑单测，
     `mcp-integration.test.ts` 测的是**旧 dist** —— 绿灯不代表新代码对。
- **修复方向**：把该测试改为从源码路径导入（`../../daemon/src/index.js` 或加 vitest alias），
  或在 `test:unit` 前置加 daemon build。前者更好：测试应当测源码。
  同时给 `task-manager.service.ts` 补直接单测（启动/停止/重启/竞态），它是整个重构里
  最需要覆盖的文件。

### 🟡 F7 · `vitest.config.ts` 残留已删除包的 include/exclude

- **位置**：`vitest.config.ts`
  - `test.projects[node].include` 含 `packages/pm/**`、`packages/run-core-of-geek-auto-start-chat-with-boss/**`
  - `coverage.include` 含 `packages/pm/**/*.js`、`packages/run-core-.../**/*.mjs`
  - `coverage.exclude` 里 `packages/pm/daemon.js`、`packages/pm/state.js` 两段长注释
    （连带「两扇门共同依赖」的说法）已随 P8 失效
- **影响**：配置骗人 —— 读配置的人会以为 `pm` 还在。且 P8 删包时没同步清理，属收尾遗漏。
- **修复方向**：删掉四处；`pm/state.js` 那段关于「双模块实例稀释覆盖率」的经验值得保留，
  但应移到 F6 修复处（因为它现在发生在 daemon 上）。

### 🟡 F8 · P5 的静态断言脚本没有接入任何流水线，且检查面小于它的承诺

- **位置**：`scripts/verify-p5-worker-clean.mjs`
- **实测**：`node scripts/verify-p5-worker-clean.mjs --strict` **当前通过**（21 个项目内文件，
  零 `from 'electron'`）。但：
  - 全仓 grep `verify-p5-worker-clean` **只命中脚本自身的注释** —— 没有 npm script、
    没有 CI、没有 pre-commit。它是一次性的人工核对，不防回归。
  - 它的入口是 4 个 **flow 模块**，而 worker 的**真实进程入口**是
    `packages/ui/src/main/index.ts`，那里第 8 行就是 `import { app } from 'electron'`。
    所以「worker 已纯 Node 化」成立于 flow 层，不成立于「这个进程能用裸 node 跑起来」。
    P6 的 runtime 可插拔要真正兑现，这条边界得说清楚。
- **修复方向**：加 `"verify:worker-clean"` npm script 并挂进 `test:unit` 之前或 CI；
  在脚本头部注释里把「检查面 = flow 模块，不含 Electron 进程入口」写明，别让下一个读者高估它。

### 🟡 F9 · `ui/src/main/features/` 18 个文件零覆盖，P5 只有 E2E 兜着

- **位置**：`packages/ui/src/main/features/{messageBox,cookieAssistant,browserAssistant,llmConfig,resumeEditor,readNoReplyReminderLlmMock}/{window,ipc,standalone}.ts`
- **现状**：全部 0% 行覆盖；`vitest.config.ts` 的 `coverage.exclude` **没有**排除它们
  （只排除了 `main/window/**` 与三个 `features/*.ts` 单文件），所以它们是压垮 80% 门槛的主力。
- **判断**：`window.ts` 是纯 BrowserWindow 装配，交 E2E 合理；但 `ipc.ts`（handler 注册、
  幂等防御 —— `d7b701e` 专门修过一次 ordering + idempotent 问题）和 `standalone.ts`
  （模式路由、退出清理）**有可测纯逻辑**，0% 说不过去。
- **修复方向**：要么给 `ipc.ts` / `standalone.ts` 补组件级/单元测试，
  要么把 `window.ts` 显式加入 `coverage.exclude` 并**逐项注明理由**（项目既有约定），
  让门槛回到诚实的分母上。不要靠调低 80% 这个数字来解决。

### 🟢 F10 · 整洁度与小隐患（可批量清）

| # | 位置 | 问题 |
|---|---|---|
| a | `daemon/src/shared/state.js:31` | `userProcessClients` 声明后全仓无消费 —— 旧 JSONL 时代遗物，删 |
| b | `connect-to-daemon.ts:88,98` | `wasConnected` 是模块级变量却当 close handler 的临时量用，且声明在使用它的函数之后；应改成 handler 内 `const` |
| c | `daemon/src/sessions/session-registry.ts:6-8` | 文档仍写「本阶段（P1）…归属关系属于 P2」，P2 早已归档，注释误导 |
| d | `daemon/src/data/records.controller.ts` | 6 个写端点用 `@Body() body: any`，无 DTO/ValidationPipe；畸形 body 直落 TypeORM |
| e | `shared/process-group.js:191-200` | Windows 分支把 `marker` 字符串拼进 PowerShell `-Command`。当前 marker 是 UUID 风险低，但 `killProcessesMatching` 只校验 `length >= 8`、不校验字符集 —— 加个 `^[A-Za-z0-9-]+$` 白名单 |
| f | `daemon/src/tasks/task-manager.service.ts:345-348` | 四行多一个空格缩进，lint 未覆盖到（手工/AI 补丁痕迹） |
| g | `packages/{pm,run-core-of-geek-auto-start-chat-with-boss,geek-auto-start-chat-with-liepin}` | 三个空目录（仅剩 stale `node_modules`）留在 `packages/` 下，`pnpm-workspace` 会扫到 |
| h | 环境 | 本机 Node v24.13.0 ≠ `volta.node` v20.16.0，`rebuild:better-sqlite3:node` 已警告；ABI 按 v24 准备，与打包/CI 的 v20 不一致 |
| i | 单测输出 | `UiRequestsService` 在单测里打了几十行 DEBUG 到 stdout，淹没测试摘要；测试期应静音 logger |

### 未修复的历史缺陷（`openspec/KNOWN-ISSUES.md`）

KI-2（block-set 键身份不一致，🟠 去重可能失效）、KI-3、KI-4、KI-5、KI-6、KI-7、KI-8、KI-9
**仍为 OPEN**，本次复核未发现它们被修掉。KI-2 是其中唯一有用户可见后果的（重复开聊），
建议在下一轮里优先转成变更。

---

## 四 · 待办清单

> 分组即建议的提交/变更边界。每组独立可回滚，符合 CLAUDE.md 的「纯搬运与行为变更分开提交」。

> **十组（G/H/A/I/B/C/D/E/J/F）已全部处理完毕**（2026-09-27），
> 回溯立项为 8 个 OpenSpec 变更——其中 7 个已归档，`fix-block-set-dedup`
> 因 **Windows 专项无法在 macOS 验证**而标注「不具备合并条件」，暂留 `changes/`。
>
> 整份清单只剩 **1 项未完成**：Windows 专项（`taskkill /T` 整树终止、锁文件竞态）。

### A · 主流程阻断 + 归属接线 —— ✅ **已完成**（`fix(daemon,ui): 打通会话归属`）

- [x] **A1** `user-process-register` 的归宿定了：**删除**，不补 `POST /api/sessions`。
      理由——会话身份在新架构里本来就是 WS 连接（events-server 每条连接生成一个
      sessionId）。再加一个 HTTP 注册端点会造出**第二种**会话概念，且与 WS 生命周期
      脱钩。改为服务端在建连时以 `session-established` 把 sessionId 下发给客户端。（F1）
- [x] **A2** 补齐三处 unhandled rejection：`main/index.ts` 的入口 async IIFE、
      `OPEN_SETTING_WINDOW` 的 `whenReady.then`。（F1）
- [x] **A3** `start-worker` 带上 `owner: session:<id>` 与 `persistent`。（F4）
- [x] **A4** `events-server` 新增幂等 `forget()`，**close / error / 心跳判死三条路径**
      收口到它，经注入的 `onSessionGone` 触发 `stopTasksOwnedBy()`。（F3）
- [x] **A5** `session-ownership.test.ts`（5 例）覆盖规范三个 Scenario。（F3/F4）
- [x] **A6** `connect-to-daemon.contract.test.ts`（10 例）**不 mock 传输层**，
      逐条打通全部 7 条映射；另导出 `MAPPED_MESSAGE_TYPES` 并断言「映射表每条都被
      覆盖」，防止新增映射漏测。（T-1）

> **归属语义不是新决定，是恢复原行为。** `c4ebdb0` 的 `pm/daemon.js:208` 每次
> `start-worker` 都无条件登记 `socket → workerId`，`:86` 的 socket close 里逐个
> `stopWorker`。「谁启动的、谁断开就停」本来就是默认，旧实现里根本没有 detached。
>
> **修复过程中自己踩了一次同类问题**：`connectToDaemon()` 原在 WS `open` 就 resolve，
> 而 `session-established` 是之后的一帧，调用方紧接着发 `start-worker` 时 sessionId
> 可能还是 null——任务照样落到 detached。改为**等握手帧到手才算连上**（3s 兜底）。
> 这是压测中暴露的，不是想出来的。

### B · MCP 工具契约 —— ✅ **已完成**（`fix(mcp)`）

- [x] **B1** 查询名改为 `autoStartChatRecord` / `jobLibrary`，并集中声明为
      `DaemonClient.RECORD_QUERY_NAMES`。（F2）
- [x] **B2** `/api/records/job/:id` → `/api/records/job-history/:encryptJobId`。（F2）
- [x] **B3** 5 个依赖未落地端点的工具改为 `pendingEndpointsReady` 开关控制，
      默认**不注册**。宁可少一个工具，不要留一个会骗人的——LLM 客户端会反复重试
      并据此编造结论。名字单列 `PENDING_*_TOOL_NAMES`，对端就绪时并回去即可。（F2）
- [x] **B4** `tool-contract.test.ts`（10 例）：起真实 daemon，把每个注册的 handler
      真调一次，断言不返回 `Error:`；并断言「注册清单 == ALL_TOOL_NAMES」与
      「调用顺序表覆盖全部工具」。兑现了 `redactor.ts:7` 那句一直没实现的承诺。（T-2）

### C · 测试可信度 —— ✅ **已完成**（`restore-coverage-gate`）

- [x] **C1** vitest alias 把 `@geekgeekrun/daemon` 指向源码。
      `task-manager.service.ts` 由 8.69% → 71.85%——**原来的数字是假的**，
      它其实一直被集成测试充分驱动，只是经包名落到 dist 成了第二个模块实例。（F6）
- [x] **C2** 本项被 C1 取代：覆盖率上来后无需再补「为覆盖而写」的单测；
      真正补的测试见 C3。
- [x] **C3** 补 `features/*/ipc.ts`、`standalone.ts` 测试；
      `features/*/window.ts` 进 `coverage.exclude` 并写明理由——它本就在
      `main/window/**` 的排除范围内，`a666a16` 拆分时**排除规则没跟着搬**。（F9）
- [x] **C4** 清掉 `vitest.config.ts` 里 `pm` / `run-core-*` 的残留。（F7）
- [x] **C5** `pnpm test:coverage` 绿：**Lines 80.6%，门槛 80% 未下调**，
      并已接进 CI（替换原 `test:unit` 步骤）。

> 另修一处被暴露的既有缺陷：renderer store 的 `getRunningTasks` 由模块级
> `setInterval` 每 2 秒驱动却没有 try/catch（相邻的 `checkUpdate` 有），
> 环境拆除后再触发一次即 unhandled rejection，把整轮 coverage 判失败。
> 该文件我未曾改动，是新增用例改变时序把它暴露出来的。

### D · 兜底与工装 —— ✅ **已完成**（`tidy-migration-leftovers`）

- [x] **D1** 自动开聊的浏览器临时 profile 目录名带上 taskId。
      **已读不回暂不跟进**：它走 Playwright 的 `launch()`，不暴露 profile 目录，
      要带 marker 得改成 `launchPersistentContext`——那是行为变更，
      为一道第三层兜底不值得。差异已在代码注释中记录。（D-finding 5）
- [x] **D1b** 新增 process-group 的 marker 机制测试（命中 / 未命中 / 字符集不安全 /
      过短）。此前这道兜底没有任何断言，才会悄悄退化。
- [x] **D2** 已在 `close-verification-gaps` 中完成。
- [x] **D3** `verify-p5-worker-clean.mjs` 头部写明检查面边界：起点是 flow 模块，
      不是 worker 的真实进程入口，通过 ≠「worker 能用裸 node 跑起来」。（F8）

### E · 整洁度 —— ✅ **已完成**（`tidy-migration-leftovers`）

- [x] **E1** 删 `userProcessClients`。（F10-a）
- [x] **E2** 已在 `wire-session-ownership` 中顺带完成。（F10-b）
- [x] **E3** 更新 `session-registry.ts` 的过期 P1/P2 注释。（F10-c）
- [x] **E4** 6 个 `@Body() body: any` 换显式类型 + 入参守卫，畸形请求返回 400
      而不是穿到 TypeORM 才 500；新增 8 条用例。
      **对原计划的有意偏离**：没用 class-validator + ValidationPipe——那要新增两个
      运行期依赖，而这些端点收的是 BOSS 深层嵌套原始载荷，DTO 树要么巨大、
      要么松到不校验任何东西。字段白名单那一层由 service 负责。（F10-d）
- [x] **E5** marker 字符集白名单。（F10-e）
- [x] **E6** 修缩进并扫全包确认无同类。（F10-f）
- [x] **E7** 删三个空目录（均未被 git 跟踪，故不出现在 diff 里）。（F10-g）
- [x] **E8** `release-ui.yml` 三个构建 job 补 `setup-node@20.16.0`。
      此前它们**完全不装 Node**，用 runner 自带版本——而 better-sqlite3 是原生模块、
      对 ABI 敏感。**本机遗留**：`pnpm` 跑脚本用的是 v24.13.0 而非 volta 钉的
      v20.16.0（ABI 脚本已有告警），属本地工具链问题，未改动。（F10-h）

### G · 恢复可构建性 —— ✅ **已完成**（提交见 `fix(ui)` / `chore`）

> 完成后：`pnpm --filter geekgeekrun-ui build` **绿**，`pnpm test:unit` 911/911 **绿**。
> `typecheck` 的语法错误已清零，剩 131 个历史类型错误（已确认为遗留，见 §二）。

- [x] **G1** 修两处未闭合的内层 `try`（`:313` / `:376`）。
      **执行时修正了本条的写法**：原文说「只补闭合」是不可能的 —— 裸 `try {}` 无
      `catch`/`finally` 本身就是非法语法。内层 `try` 原本只为承载
      `finally { app.dock?.hide() }`，dock 调用既已有意删除，正确做法是**删掉这层
      多余的 `try`**。已核对语义等价（异常照样落到外层 catch）。（D10）
- [x] **G2** 恢复 `packages/utils/puppeteer/local-storage.mjs`。
      选择「恢复 Puppeteer 版」而非「改用 Playwright 版」，因为
      `geek-auto-start-chat-with-boss/index.mjs` 确实仍是 Puppeteer 流程
      （`:1721` 用的是 `page.setCookie`，Playwright 对应的是 `context.addCookies`）。
      已核对恢复内容与被删版本逐字等价（仅 prettier 风格差异）。
      文件头写明了「什么前提下才可以再删它」。（D1）
- [x] **G2b**（计划外，修 G2 时暴露）恢复 `boss-operation.ts` 的 289 行文件体与 7 个导出。（D16）
- [x] **G3** `waitForPage` 的实参改为 `pageMapByName.boss!.context()`。
      用 `Page.context()` 而非模块级 `context` 变量：它是局部的、不依赖模块状态，
      也正好是原 `page.browser()` 的对应物。（D11）
- [x] **G4** 给 `packages/utils/playwright/` 补 4 份 `.d.mts`
      （`wait` / `local-storage` / `block-navigation` / `cookie`）。
      **已验证声明真的起作用**：故意把 G3 改回 `.browser()`，`tsc` 报
      `TS2339: Property 'browser' does not exist on type 'Page'`；改回 `.context()` 即消失。（D11）

### H · 焊上验证口子 —— ✅ **已完成**

> 背景：本仓库此前**没有任何 push / PR 上的 CI**，唯一的 workflow 是
> `release-ui.yml`（只由 `ui-v*` tag 触发）。这就是 D10 能活 13 个提交的根因。

- [x] **H1** 新增 `.github/workflows/ci.yml`，push（非 tag）与 PR 触发，顺序为
      `verify:modules` → `verify:worker-clean` → `typecheck 棘轮` → `test:unit` → `build UI`
      （静态检查在前、最快失败；构建在最后做终审）。整条流水线已在本地按同样顺序实跑通过。
- [x] **H2** 新增 `scripts/verify-module-resolution.mjs` + `pnpm verify:modules`。
      **设计上放弃了原方案**「逐个 `await import()`」：它会误报 —— 例如
      `@geekgeekrun/sqlite-plugin/dist/entity/ChatStartupLog` 这类**无扩展名**说明符
      在 Node ESM 下解析失败，但它走的是 vite/rollup 打包，打包器会补扩展名。
      改为**按打包器与 TypeScript 的规则做静态解析**（含 `.js`→`.ts` 改写、
      `/index.*`、`dist/`→`src/` 回退），范围只覆盖相对路径与 `@geekgeekrun/*`
      （外部 npm 包交给 pnpm，重做只会误报）。
      **已验证能看见失败**：把 D1 的文件临时移走，脚本准确报出那一条并 `exit 1`。
- [x] **H3** `verify-p5-worker-clean.mjs` 接入同一条流水线（`pnpm verify:worker-clean`）。
- [x] **H4**（计划外）新增 `scripts/verify-typecheck-ratchet.mjs` + 基线文件。
      typecheck 有 131 个历史错误，要求一次清零等于让这条门槛无限期进不了 CI，
      而「进不了 CI」正是问题的根源。棘轮的两条规则：
      **语法错误零容忍**（TS1xxx，一个都不许有）+ **类型错误只降不升**。
      语法错误单独计数是必要的 —— 实测制造一个语法错误时，**总错误数反而从 131 掉到 2**
      （语义检查被抑制），只看总数的棘轮会放行。已验证它能抓住 D10 的原始形态。

### I · 迁移期引入的行为回归 —— ✅ **已完成**（`fix(daemon,ui): 修掉迁移期引入的六处行为回归`）

- [x] **I1** `saveChatStartupRecord` 恢复逐字段枚举。新增
      `write-field-whitelist.test.ts`，其中「`opts.id` 不能改写既有行」一例
      已验证能看见失败。（D2）
- [x] **I2** 恢复旧语义：信号致死（`code === null`）交由 `reason.restartable` 决定，
      不再被 `?? 0` 折成「永不重启」。（D3）
- [x] **I3** 补 `POST /api/records/user-info` + service + plugin 包装，hook 接回去。
      `user-info-persistence.test.ts` 断言的是**视图里真的读得到 userName**，
      而不是「函数没报错」。（D4）
- [x] **I4** daemon 挂 `SIGTERM` / `SIGINT`：先停可回收任务（detached 不受影响），
      再 `close()` 清锁。（D5）
- [x] **I5** 「上报了未登记的退出原因」告警补回 exit handler。（D6）
- [x] **I6** 删掉 `ensureIpcPipeName` / `GEEKGEEKRUND_PIPE_NAME` 全套；重试改为
      **清理陈旧锁文件**后再起——原来的「换端口重试」重置的是一个没人读的文件，
      两次尝试输入完全相同，必然同样失败。两次都失败现在会向调用方抛错。（D12）

### J · diff 审查发现的整洁度 —— ✅ **已完成**（`tidy-migration-leftovers`）

- [x] **J1** parser 去重到 `@geekgeekrun/utils/parser.mjs`（含 `.d.mts`），
      两处改薄 re-export，既有导入路径不变。选 utils 而非让一方 re-export 另一方，
      是因为 daemon 与 sqlite-plugin 之间**没有运行期依赖**，互相引用会引入新的
      构建顺序耦合。（D7）
- [x] **J2** worker stderr 日志等级 warn → error。（D8）
- [x] **J3** 删 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE` 的兼容解析。（D9）
- [x] **J4** 删零消费方的 `AUTO_CHAT_ERROR_EXIT_CODE`。（D13）
- [x] **J5** 补齐六项幽灵依赖声明。（D14）
- [x] **J6** KNOWN-ISSUES：KI-7 / KI-9 改 FIXED 并注明依据。（D15）

### F · 原有 backlog —— ✅ **基本完成**（`fix-block-set-dedup`，Windows 专项除外）

- [x] **F-KI2** —— **原记载一半是误报，已更正**。
      「读写键身份不一致」不成立：`encryptBossId`（推荐列表项）与
      `encryptUserId`（岗位详情）是**同一个 boss 身份**的两个字段名，
      证据是持久层 `persistence-write.service.ts:74/94/152` 的
      `boss.encryptBossId = jobInfo.encryptUserId`；且岗位详情载荷上根本没有
      `encryptBossId`，按原「修复方向」改会写入 `undefined`，**把本来能用的去重改坏**。
      第二条主张（`:1484` 跨键域 `.includes`）成立且已修。
- [x] **F-KI3..9** KI-3 / KI-5 / KI-6 / KI-8 已修；KI-4 只消歧不改行为
      （`30*30*1000` 与 `15*60*1000` 相等，是否应为 30 分钟属产品取舍）。
      KI-6/7/8 那些「锁定现状」的断言已一并改为断言修复后的行为——否则它们会把
      缺陷永久钉住。
- [x] **F-E2E（桌面部分）** 首次跑通：42 passed / 9 failed / 3 skipped → 修复后
      **53 / 0 / 3**。
- [ ] **F-E2E（Windows 专项）** 未验证，**据此「不具备合并条件」**，
      `fix-block-set-dedup` 暂不归档。续作入口已写进该变更的 tasks.md。
      —— 现在 6.4 / 6.5 已改为**按平台条件跳过**（此前是无条件 skip，
      意味着即使在 Windows 上也不会执行）。在 Windows 上跑 `pnpm test:e2e`
      即可自动执行它们，这就是本项剩下要做的全部。
- [x] **F-CR2** 第二轮评审已做（见下）。

#### F 组挖出的两件 backlog 没记、但更严重的事

**① 跨轮次去重整个失效。** `sqlite-plugin` 的 `mainFlowWillLaunch` 在 P9 端点化时
被改成 stub（只打一句「历史记录查询 stub 返回空」就返回），注释写着「正确做法是让
daemon 暴露 GET 端点」——那些端点后来确实落地了，但这段没跟着恢复。
于是规范 `data-persistence` 的「持久层作为跨轮次记忆回灌屏蔽集合」完全不成立：
**每一轮都从空屏蔽集合开始，对 30 天内已聊过的 boss 重复开聊**。
这正是 KI-2 描述的那类用户可见危害，但范围大得多。已按规范恢复。

**② 六个助手窗口在打包产物里加载不到渲染页。** 路径写成 `../../`，正确是 `../`
（electron-vite 把主进程全部打进 `out/main/`，`__dirname` 与源码层级无关）。
可用的 `mainWindow.ts` 写的正是 `../`，所以冒烟用例一直是过的。
开发态走 `ELECTRON_RENDERER_URL`，**只在打包产物上暴露**。
E2E 那 9 个失败全部源于此。

> **时间线值得记下来**：`c2db60a`（打断构建）→ `02bb75a`（新增这批 standalone E2E
> 用例）。也就是说**这些用例是在构建已经坏掉之后写的，从未跑绿过**——
> 它们「存在」了近一个月，却从未验证过任何东西。

---


---

## 五 · diff-scoped 评审（`c4ebdb0..c6edbfc`）

> 与 §三 的区别：§三 问「现在什么是坏的」，本节问「**这轮重构改坏了什么**」。
> 方法是逐文件比对区间 diff，并对声称「纯搬运」的改动做等价性核对。
> 编号 `D*` 与 §三 的 `F*` 独立。

### 批次一 · daemon + 数据面 + 删除面（已完成）

#### 🔴 D1 · 删除 `utils/puppeteer/` 时漏了消费方，自动开聊核心脚本已无法加载

- **位置**：`packages/geek-auto-start-chat-with-boss/index.mjs:12`
  `import { setDomainLocalStorage } from '@geekgeekrun/utils/puppeteer/local-storage.mjs'`
- **引入提交**：`1439ff0 chore: delete utils/puppeteer/ — 零消费方` ——「零消费方」的判断只覆盖了
  已迁到 Playwright 的 `packages/ui/`，漏掉了这个仍在用 Puppeteer 的独立包。
- **实测证据**：

  ```
  $ node --input-type=module -e "await import('./packages/geek-auto-start-chat-with-boss/index.mjs')"
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module
    '.../packages/geek-auto-start-chat-with-boss/node_modules/@geekgeekrun/utils/puppeteer/local-storage.mjs'
    imported from .../packages/geek-auto-start-chat-with-boss/index.mjs
  ```
- **影响**：这是 `mainLoop` / `initPuppeteer` 所在的文件，
  由 `flow/GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:102` 的 `await import()` 加载。
- **⚠️ 本条的影响判断在修复时被订正**：初稿据 `externalizeDepsPlugin.exclude` 推断该包
  「保持 external → 构建能过、运行时炸」。**推断错了**。修好 D10 让构建能往下走之后，
  rollup 实测报的是

  ```
  [vite]: Rollup failed to resolve import "@geekgeekrun/utils/puppeteer/local-storage.mjs"
    from ".../packages/geek-auto-start-chat-with-boss/index.mjs"
  ```

  ——该包是被**打进 bundle** 的，所以 D1 同样是**构建期**失败。教训是：涉及打包器行为的
  结论要以实跑为准，不要从配置反推。
- **为什么三道防线都没拦住**：`index.mjs` 在 `coverage.exclude` 里（「无法脱站测试」），
  单测不加载它；E2E 的 `auto-start-chat.spec.ts` 不触达真实 BOSS，也不会走到 `mainLoop`；
  `verify-p5-worker-clean.mjs` 只查 Electron API，不查模块可解析性。
- **修复方向**：
  - 立刻：把 `local-storage.mjs` 的 Puppeteer 版本恢复（或让 `index.mjs` 改用 Playwright 版
    并同步 `browser` → `context` 的调用差异 —— 注意这不是改个 import 就完事，
    Playwright 版签名收的是 `context`）。
  - 防回归：加一条「**所有 worker 入口可被 `import()` 成功**」的冒烟测试（见待办 G1）。
    这类「删依赖漏消费方」只靠人工 grep 必然会再犯。

#### 🟠 D2 · 写入路径的字段白名单在迁移中丢失，`opts` 直通 HTTP body

- **位置**：`packages/daemon/src/data/persistence-write.service.ts:187-192`（`saveChatStartupRecord`）
- **旧实现**（`sqlite-plugin/src/handlers.ts`，已删）用解构**枚举**了允许的三个字段：

  ```ts
  { autoStartupChatRecordId = undefined, chatStartupFrom = undefined, jobSource = undefined } = {}
  ```
- **新实现**改成 `Object.assign(log, { date, encryptCurrentUserId, encryptJobId, ...opts })`，
  而 `opts` 来自 `records.controller.ts` 的 `@Post('chat-startup')` → `body.opts ?? {}`，
  且该端点是 `@Body() body: any`、无 DTO / ValidationPipe。
- **影响**：任意 JSON 键被 `Object.assign` 到 TypeORM 实体上。其中 `opts.id` 最要紧 ——
  主键被设上后 `repository.save()` 从 INSERT 变成对**既有行的 UPDATE**，
  即可改写任意一条开聊记录。触发前提是能到达 daemon（回环 + 令牌），
  所以不是远程可利用，但它是**这轮迁移把进程内调用改成 HTTP 端点时丢掉的一道校验**。
- **佐证这是笔误而非设计**：同一文件的 `saveMarkAsNotSuitRecord:208-218` 仍在逐字段枚举，
  两者写法不一致。
- **修复方向**：`saveChatStartupRecord` 恢复逐字段枚举（与邻居对齐）；
  顺带给 6 个写端点上 DTO + ValidationPipe（与 §三 F10-d 合并处理）。

#### 🟠 D3 · 「与旧 daemon.js 同逻辑」不成立：`code ?? 0` 改变了信号致死的重启语义

- **位置**：`packages/daemon/src/tasks/task-manager.service.ts:250` 附近

  | | 旧 `pm/daemon.js:415` | 新 `task-manager.service.ts` |
  |---|---|---|
  | 判定 | `!noAutoRestartExitCodeSet.has(code)` | `!noAutoRestartSet.has(code ?? 0)` |
  | 集合初值 | `new Set([0])` | `new Set([0])` |
  | 信号致死（`code === null`） | `has(null)` = false ⇒ **按 `reason.restartable` 决定，可重启** | `has(0)` = true ⇒ **永不重启** |
- **影响**：被信号杀死的 worker 不再自动重启。最现实的场景是 Chromium 把 worker 拖到 OOM
  被内核 SIGKILL —— 旧行为会拉起来接着跑，新行为就此停摆，且用户侧只看到任务无声消失。
  （用户主动「停止」那条路径不受影响：它走 `stoppedTaskIds`，`isStopped` 已为 true。）
- **注意**：这段代码的紧邻注释写的是「exit handler —— 与旧 daemon.js 同逻辑」，
  与实际不符。CLAUDE.md 的实施纪律要求「删除旧实现之前先做等价性比对……逐字段 diff；
  全绿才允许删」——这一条没有执行。
- **修复方向**：确认期望语义后二选一：恢复 `has(code)`（回到旧行为），
  或保留现行为但把注释改成「有意收紧」并补一条单测锁定。**不要留着现在这个状态**——
  代码和注释互相矛盾，下一个读者必然按注释理解。

#### 🟡 D4 · UserInfo 持久化被静默移除

- **位置**：`packages/sqlite-plugin/src/index.ts:67`
  `// UserInfo 持久化暂未通过 daemon 端点暴露——这里只存到内存`
- **旧实现**在 `userInfoResponse` hook 里 `userInfoRepository.save({ encryptUserId, name })`。
- **影响**：`user_info` 表自迁移后不再有新行。`VChatStartupLog` 与 `VMarkAsNotSuitLog`
  都 `LEFT JOIN user_info` 并 `SELECT user_info.name as userName` ⇒ 新数据的 `userName` 恒为 NULL。
  当前 `MainLayout/*.vue` 没有渲染 `userName`，所以 app 界面暂时看不出来；
  但 MCP 的 `query_chat_records`（修好 F2 之后）会返回空账号名，且多账号场景下这列本该是关键区分字段。
- **修复方向**：补一个 UserInfo 写端点，或明确记录「本字段作废」并从 view 里摘掉 ——
  现在这个「留着列、不再写值」的中间态最坏。

#### 🟡 D5 · daemon 没有任何信号处理器，SIGTERM 会留下陈旧锁 + 孤儿任务

- **位置**：`packages/daemon/src/index.ts:137-140` 只挂了 `process.once('exit', onExit)`；
  全包 grep 无 `SIGTERM` / `SIGINT` 监听。
- **问题**：Node 在无监听时对 SIGTERM 的默认处理是直接终止进程，**不触发 `'exit'` 事件** ⇒
  `removeLockFile` 不执行、`close()` 不执行。代码注释只承认了 SIGKILL
  （「那是 P2 的陈旧锁接管要解决的」），漏掉了 SIGTERM —— 而 SIGTERM 恰恰是「优雅停止」
  的常规信号（服务化托管、`kill <pid>` 默认、以及这套代码自己对子进程用的信号）。
- **另外**：`close()` 本身也不停止运行中的任务。空转退出那条路不受影响（`isIdle` 要求
  `tasks === 0`），但任何其它关闭路径都会留下孤儿，只能靠任务自己的失联自杀兜底。
- **修复方向**：挂 `SIGTERM` / `SIGINT` → `close()` + 停止全部非 detached 任务 → `process.exit`。

#### 🟡 D6 · 「未登记的退出原因」告警在迁移中丢失

- **旧实现**（`pm/daemon.js:416-421`）在 `reason.source === 'reported'` 且原因码不在
  `protocol.EXIT_REASON` 里时 `console.warn`，注释写明它的用途：
  「若这是拼写错误，它会导致反复重启」。
- **新实现**没有这段。`task-manager.service.ts` 里的 `logger.warn` 全部属于别的场景
  （invalid owner / stderr / 熔断 / 升级强杀 / 残骸清理）。
- **影响**：拼错的 `exitReason` 会静默退化为「可重启」，从而进入重启循环，
  而这条本该第一时间提示的告警没了。熔断状态机（`restart-policy.ts`）会兜住循环不失控，
  但归因线索丢失。
- **修复方向**：把这段告警补回 exit handler。

#### 🟢 D7 · `parser.ts` 现存两份活副本

- `packages/sqlite-plugin/src/utils/parser.ts` 与 `packages/daemon/src/utils/parser.ts`
  去空白后仅差一处类型注解（`formatCompanyScale` 的参数类型），逻辑相同。
- 两份都有活消费方：`CompanyLibrary.vue:59` 从 sqlite-plugin 深路径导入，
  `persistence-write.service.ts:13` 从 daemon 本地导入，且 `sqlite-plugin/src/index.ts:135`
  仍 `export * from './utils/parser.js'`。
- **风险**：薪资/规模解析规则改一处忘另一处，表现为「列表页显示与入库值不一致」。
- **修复方向**：留一份（放 `@geekgeekrun/utils` 或 protocol），另一份改为 re-export。

#### 🟢 D8 · worker stderr 的日志等级从 error 降为 warn

- 旧：`console.error('工具进程 ${workerId} 错误:', ...)`；
  新：`task-manager.service.ts:223` `this.logger.warn(...)`。
- 与 KI-5（error 被误标 warn）同类问题，只是这次发生在 daemon 侧。
  排障时按 error 过滤会漏掉 worker 的全部 stderr。

#### 🟢 D9 · P8 声明要删的兼容路径没删

- `task-manager.service.ts` 仍解析 `GEEKGEEKRUND_NO_AUTO_RESTART_EXIT_CODE`，
  而 `run-common.ts:44` 的注释写「守护进程侧对该变量的解析保留为兼容路径……随 P8 一并删除」。
  P8 已归档，这段仍在。顺带一提：`''.split(',').map(parseInt)` 会往集合里塞一个 `NaN`
  （旧代码同样如此，不是新引入）。

### 批次一的「已核对，确认无问题」清单

记录下来，避免下一轮重复审计：

| 核对项 | 结论 |
|---|---|
| 19 个 TypeORM 实体从 sqlite-plugin 移到 daemon | ✅ 字段 1:1，无增减 |
| 5 个 View 的 SQL 表达式 | ✅ 去空白后逐字一致 |
| 10 个写入/查询函数 inventory | ✅ 全部保留，无遗漏 |
| 被删的 `utils/puppeteer/{block-navigation,wait}.mjs` | ✅ 已正确迁到 Playwright 版，无悬挂消费方 |
| 移除 `PUPPETEER_EXECUTABLE_PATH` 注入 | ✅ 只在已迁 Playwright 的路径移除；Puppeteer 的自动开聊 worker 仍在 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN/index.ts:101` 设置 |
| 6 个被删的 db IPC 通道 | ✅ 渲染层已无调用 |
| 渲染层 invoke 的全部通道 vs 主进程注册 | ✅ 无悬挂（10 个疑似悬挂经复核均在 `features/*/ipc.ts` 注册） |
| `auth/authorize.ts` 安全边界 | ✅ Host 强制回环挡 DNS rebinding、Origin 白名单合理、令牌恒定时间比较；无 Origin 放行是非浏览器客户端所必需，令牌仍是屏障 |
| `lifecycle/idle-supervisor.ts` | ✅ `isIdle` 要求 `tasks === 0`，不会杀掉运行中的任务；两级宽限期设计正确、可取消 |
| `lifecycle/schedules.ts` | ✅ 读不到一律返回 0，失败方向选得对（宁可早退也不要永不退） |
| `daemon/src/utils/parser.ts` 逻辑 | ✅ 与旧实现等价（另见 D7 的重复副本问题） |


### 批次二 · UI 侧（已完成）

#### 🔴🔴 D10 · `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts` 语法错误，UI **当前构建不出来**

这是整轮评审最重的一条，它同时解释了为什么其它几条（D1、D11）能长期潜伏。

- **位置**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:313` 与 `:376`
  两处 —— 内层 `try {` 从未闭合。
- **引入提交**：`c2db60a refactor(worker): migrate all worker flows from Electron to pure Node + --mode routing`。
  该提交把

  ```ts
  try {
    try {
      await app.dock?.show()
      await loginWithCookieAssistant()
    } finally {              // ← 这个 finally 块闭合了内层 try
      await app.dock?.hide()
    }
    bossCookies = readStorageFile('boss-cookies.json')
  } catch (err) {
  ```

  改成

  ```ts
  try {
    try {
      const { exitCode } = await requestCookieAssistant()
      if (exitCode === 1) {
        throw new Error('USER_CANCELLED_LOGIN')
      }
    bossCookies = readStorageFile('boss-cookies.json')   // ← 内层 try 的闭合花括号随 finally 块一起被删掉了
  } catch (err) {
  ```

  删 `app.dock` 是对的（worker 去 Electron 化），但删除时把内层 `try` 的闭合一并带走了。
- **实测证据**：

  ```
  $ pnpm --filter geekgeekrun-ui typecheck
  index.ts(346,3): error TS1472: 'catch' or 'finally' expected.
  index.ts(413,3): error TS1472: 'catch' or 'finally' expected.
  index.ts(859,1): error TS1005: '}' expected.
  Exit status 2

  $ pnpm --filter geekgeekrun-ui build
  Error: [vite:esbuild] Transform failed with 1 error:
  .../READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:346:2: ERROR: Expected "finally" but found "sendToDaemon"
  Exit status 1
  ```
- **影响链条**：
  1. `pnpm --filter geekgeekrun-ui typecheck` 失败（CLAUDE.md 列出的常用命令之一）；
  2. `pnpm --filter geekgeekrun-ui build` 失败 ⇒ **UI 打不出包**；
  3. `build:unpack` 同样失败 ⇒ **`pnpm test:e2e` 不是「没跑」，而是「跑不了」**。
     §二 里那条门槛必须从「未跑」改判为「不可运行」。
  4. 自 `c2db60a` 之后，`standalone-assistant-modes`、`pluggable-runner-runtime`、
     `mcp-server-and-skill`、`retire-legacy-jsonl-protocol`、`migrate-read-no-reply-reminder`、
     `pause-and-confirm-on-restart-loop`、`sqlite-plugin-via-daemon-endpoints`、
     `retire-run-core-and-legacy-layer` 陆续归档，其间**所有「全部完成 / 全绿」的判断都只依据
     `pnpm test:unit`** —— 而单测碰不到这个文件（`main/flow/**` 在 `coverage.exclude`，
     也没有任何测试导入它）。这正是 §二 那张门槛表里「4 条只实跑了 2 条」的代价。
- **修复方向**：
  - 立刻：补回两处内层 `try` 的闭合（注意原 `finally` 里的 `app.dock` 收尾逻辑是**有意删除**的，
    只需闭合，不要把 dock 调用加回来）；
  - 然后重跑 `typecheck` + `build`，再重新评估 D11 与 D1 —— 它们都在这个文件能编译之后才可能被 E2E 触达；
  - 防回归：把 `typecheck` 和 `build` 接进 CI / pre-push（见待办 G2）。**只跑单测的门槛挡不住语法错误。**

#### 🔴 D16 · `boss-operation.ts` 整个文件体被误删，7 个导出全没了（修 G 组时才暴露）

这条是**修 D10 之后才浮出来的** —— 构建能往下走，才走到它。这本身说明一件事：
构建断掉期间积累的问题不止一个，`build` 绿之前没人知道底下还埋着什么。

- **位置**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/boss-operation.ts`
- **引入提交**：`141ac2d refactor: READ_NO_REPLY_AUTO_REMINDER_MAIN Puppeteer → Playwright`
- **提交信息里写的**：

  > boss-operation.ts:
  >   import { Page } from 'puppeteer' → import type { Page } from 'playwright'

  **实际发生的**：292 行只剩 3 行（就是那 3 行 import），文件体 289 行连同全部导出被删。
  该提交自己的 diffstat 就写着 `boss-operation.ts | 291 +--------------------`，没人看。
- **丢失的 7 个导出与它们的活消费方**：

  | 导出 | 消费方 |
  |---|---|
  | `sendMessage` / `getGptContent` / `sendLookForwardReplyEmotion` | `READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts`（发消息、取 LLM 回复、发「盼回复」表情——已读不回提醒的**全部**核心动作） |
  | `getValidTemplate` / `writeDefaultAutoRemindPrompt` / `defaultPromptMap` | `OPEN_SETTING_WINDOW/ipc/index.ts`（提醒话术模板的读写 IPC） |
  | `requestNewMessageContent` | `features/readNoReplyReminderLlmMock/ipc.ts`（LLM 测试助手） |
- **为什么没被发现**：`c2db60a`（D10）已经让构建断了，`141ac2d` 之后再没有任何一次
  成功构建能报出「`sendMessage` is not exported」。两个缺陷互相掩护。
- **修复**（G 组已做）：从 `141ac2d^` 取回文件体，只施加该提交**声称**要做的那一处改动
  （`import { Page } from 'puppeteer'` → `import type { Page } from 'playwright'`）。
  已核对：恢复后的文件与 `141ac2d^` 的差异**只有第 1 行**。
  函数体内用到的 `page.$()` / `page.click()` / `ElementHandle.click()` / `ElementHandle.type()`
  在 Playwright 里都存在（已从 `playwright-core/types/types.d.ts` 逐个核对），
  所以原提交的判断本身是对的 —— 错的只是那次编辑。

#### 🟠 D11 · Playwright 迁移把 `Browser` 当 `BrowserContext` 传给 `waitForPage`

- **位置**：`packages/ui/src/main/flow/READ_NO_REPLY_AUTO_REMINDER_MAIN/index.ts:222-223`

  ```ts
  const targetPage = await waitForPage(
    pageMapByName.boss!.browser(),   // ← 返回 Browser | null
  ```
- **helper 的期望**：`packages/utils/playwright/wait.mjs` 的第一个参数被用作
  `context.pages()` 与 `context.on('page', ...)`。
- **Playwright 的 API 事实**（从 `playwright-core/types/types.d.ts` 核对）：

  | | `pages()` | 说明 |
  |---|---|---|
  | `Browser` | ❌ 无 | 只有 `contexts()`；`'page'` 也不是它的事件 |
  | `BrowserContext` | ✅ 有 | `'page'` 是它的事件 |
- **后果（修复时订正，比初稿更糟）**：初稿推断是「传进去之后在 `context.pages()` 处抛
  TypeError，最终超时」。补上 `.d.mts` 后 `tsc` 给出的是更前面的错误：

  ```
  error TS2339: Property 'browser' does not exist on type 'Page'.
  ```

  Playwright 的 `Page` 上**根本没有 `browser()` 方法**（那是 Puppeteer 的 API）。
  所以它在**进入 `waitForPage` 之前**就抛 `TypeError: ...browser is not a function`，
  由 `:221` 的 `try` 接住 —— 「点开职位标题、等详情页」这一步恒定失败，连超时都等不到。
- **为什么 typecheck 没拦住**：`packages/utils/playwright/*.mjs` 是**无类型声明**的 `.mjs`，
  参数隐式 `any`。同目录只有 `*.test.mjs`，没有 `.d.ts`。
- **修复方向**：调用点改传 context（该文件 `:289` 已有模块级 `context` 变量）；
  并给 `packages/utils/playwright/` 补 `.d.ts` 或改写为 `.ts` —— 这组 helper 是
  Puppeteer→Playwright 迁移的公共承重件，无类型等于把迁移风险全押在人工核对上。

#### 🟠 D12 · 命名管道遗留使守护进程的「换端口重试」变成空转

- **位置**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts:12-23`
- **事实**：`GEEKGEEKRUND_PIPE_NAME` 与 storage 文件 `ipc-pipe-name` 在 P8 之后**只有写、没有读**
  ——唯一的读取方 `pm/daemon.js:36` 与旧 `connect-to-daemon.ts:25` 都已删除/重写。
  全仓 grep 只剩 `launch-daemon.ts` 自己那 4 处写入。
- **后果**（这才是重点，不只是死代码）：失败重试路径是

  ```ts
  console.log('cannot launch to daemon, try to change port', err)
  daemonProcess?.kill('SIGKILL')
  await ensureIpcPipeName({ isReset: true })   // ← 重置一个没人读的文件
  await startDaemon()                          // ← 输入与上一次完全相同
  ```

  端口现在由 daemon 自己 bind 决定，与管道名毫无关系。所以第二次尝试与第一次**输入相同**，
  会以相同原因确定性失败；日志里那句「try to change port」是错的。
- **附带**：两次都失败后 `launchDaemon()` 只打日志、正常返回，调用方
  （`main/index.ts` 的 default 分支 → `openSettingWindow()`）会当作守护进程已就绪继续往下走
  —— 与 §三 F1 叠加，用户看到的是一连串莫名其妙的失败。
- **修复方向**：删掉 `ensureIpcPipeName` 全部相关代码；重试若要保留，得换一个**真的会改变结果**的
  变量（例如显式指定候选端口、或先清理陈旧锁文件）；两次失败后要向调用方抛错。

#### 🟢 D13 · `AUTO_CHAT_ERROR_EXIT_CODE` 零消费方，却被重写并附了迁移说明

- **位置**：`packages/ui/src/common/enums/auto-start-chat.ts`
- 该导出从数字枚举改成字符串常量对象，并写了一段「消费方把
  `AUTO_CHAT_ERROR_EXIT_CODE[数字]` 的用法改成 `[code 字符串]`」的迁移说明。
  但全仓 grep：**消费方 0 处**（同文件另外 4 个导出分别有 15 / 8 / 13 / 13 处消费）。
  唯一曾经的消费方 `RunningOverlay/index.vue` 在同一轮里改成直接用 `reason.code` 了。
- **影响**：无功能影响，但那段注释会让读者以为有活消费方需要照它迁移。删掉即可。

#### 批次二的「已核对，确认无问题」清单

| 核对项 | 结论 |
|---|---|
| 5 个库页面从 worker_threads 通道迁到 daemon HTTP | ✅ 旧通道 resolve 的是 `{data: PagedRes}`（`createWorkerPromise` 剥掉 `_uuid` 后的形状），新 client 直接返回 `PagedRes`，渲染层的解包改动与之匹配，无形状错位 |
| 6 个被删的 db IPC 通道 | ✅ 渲染层已无调用（另见批次一） |
| `preload/index.ts` 新增 `getDaemonEndpoint` / `getMessageBoxParams` | ✅ 设计正确（每次现取 endpoint，不做一次性注入；messageBox 参数用 `handleOnce` 取后即销毁） |
| `RunningOverlay/index.vue` 退出原因呈现 | ✅ 正确改为读 `reason.message/detail`，`isNormalExit` 同时兼容 `code === 0` |
| Playwright helper 其余调用点 | ✅ `setDomainLocalStorage(context, ...)` ×2、`blockNavigation(page, ...)` ×1 参数类型均正确（唯一错的是 D11） |
| KI-7（`waitForPage` 命中后未 break） | ✅ **已随 Playwright 重写修掉**（新版有 `settled` 守卫 + 命中即 `return`）。原缺陷所在的 `utils/puppeteer/wait.mjs` 已删除。**但 `openspec/KNOWN-ISSUES.md` 仍记 `OPEN`，状态陈旧，应改 FIXED** |

### 批次三 · 其余包与依赖声明（已完成）

#### 🟡 D14 · `geek-auto-start-chat-with-boss` 的幽灵依赖远超 KI-9 的记载

- `packages/geek-auto-start-chat-with-boss/package.json` 只声明两项
  （`@geekgeekrun/sqlite-plugin`、`@geekgeekrun/utils`），而源码实际 import：

  ```
  puppeteer, puppeteer-extra, puppeteer-extra-plugin-stealth,
  puppeteer-extra-plugin-anonymize-ua, @geekgeekrun/puppeteer-extra-plugin-laodeng, json5
  ```
- 当前能跑，是因为这些都在**根** `package.json` 声明且 `.npmrc` 用 `node-linker=hoisted`
  提升到根 `node_modules`（已核实六项全部实装）。
- **风险**：严格 / 隔离 linker 下模块解析断裂 —— 与 KI-3 同类，但 KI-9 只记了
  「隐式依赖 sqlite-plugin」这一项，实际面大得多。而且 `ui` 已迁 Playwright、
  `run-core-*` 已删除，**这个包现在是仓库里唯一的 Puppeteer 消费方**，
  它的依赖声明比以前更重要，不再有别的包替它兜着。
- **修复方向**：把六项显式声明进本包 `package.json`（与 D1 一并处理最省事，都是这个包的问题）。

#### 🟢 D15 · `openspec/KNOWN-ISSUES.md` 的状态列已陈旧，两条实际已修

diff 审查顺带核出的状态偏差 —— 这份清单是「按需转成变更逐个修复」的输入，
状态错了会导致重复立项：

| ID | 清单记载 | 实际 | 依据 |
|----|----|----|----|
| KI-7 | `OPEN` | **已修** | Playwright 版 `waitForPage` 有 `settled` 守卫 + 命中即 `return`；缺陷所在的 `utils/puppeteer/wait.mjs` 已删除 |
| KI-9 | `OPEN` | **已修** | `geek-auto-start-chat-with-boss/package.json` 已声明 `@geekgeekrun/sqlite-plugin`（但见 D14：还缺六项） |
| KI-3 | `OPEN` | 仍 OPEN ✔ | `dingtalk-plugin` 依旧 import `dayjs` 而不声明（幽灵依赖扫描已复核） |

#### 模块可解析性冒烟（这轮新增的检查手段）

对 13 个包入口逐个 `await import()`：

```
❌ packages/geek-auto-start-chat-with-boss/index.mjs        ERR_MODULE_NOT_FOUND   ← 即 D1
✅ 其余 12 个（protocol ×2 / client-sdk / utils ×2 / utils-playwright ×4 /
              dingtalk / launch-* ×2 / geek-auto 的 runtime-file-utils）
```

**只有 D1 一处失败**。这说明待办 G1（把这条冒烟固化成测试）成本极低而收益确定
——它本可以在 `1439ff0` 当天就拦住 D1。

#### 批次三的「已核对，确认无问题」清单

| 核对项 | 结论 |
|---|---|
| `sqlite-plugin/package.json` 移除 `typeorm` / `better-sqlite3` / `reflect-metadata` / `lodash` / `cli-highlight` | ✅ 正确 —— 源码只剩 `import type`，无任何运行期使用（已 grep 核实） |
| `ui/package.json` 删掉 `postinstall: electron-builder install-app-deps` | ✅ 未断链 —— 该步骤移到 `ui/scripts/steps/build-sqlite-plugin.mjs:39`，与 CLAUDE.md 记载的 ABI 自愈机制一致 |
| `daemon` / `mcp-server` / `client-sdk` / `protocol` 四个新包的依赖声明 | ✅ 完整（含 workspace 内部依赖），无幽灵依赖 |
| `packages/protocol` 无 `main`/`exports` | ✅ 不是问题 —— 消费方一律走深路径（`@geekgeekrun/protocol/exit-reasons.mjs`），全仓无裸包名导入 |
| `pm` / `run-core-*` 的 `package.json` 删除 | ✅ 无残留引用（`@geekgeekrun/pm` 仅剩 `LAUNCH_DAEMON.ts:4` 的一句注释） |
| 6 份 TypeORM migration 从 sqlite-plugin 移到 daemon | ✅ git 识别为 R100/R085/R082 重命名，内容等价 |


---

## 六 · 第二轮评审（CR2）

针对 §〇 列出的「未审阅」区域。方法以**定向扫描**为主：按前几轮反复出现的缺陷类型
去找同类，而不是逐行通读。

### 🟡 C1 · P6「runtime 可插拔」名义存在、实测完全跑不起来（**已修，且结论比初判严重**）

- **初判有误，需更正**：我最初写的是「worker 的 argv 切片硬编码，非默认 runtime 下
  会错位」。实测后**这一条不成立**——minimist 对具名 flag 与位置无关，
  `--mode` / `--run-record-id` 在 electron / node / bun / deno 四种 argv 布局下
  **都能正确解析**，且全仓无人读位置参数 `_`。
- **真正的问题更靠前**：worker 的进程入口是 electron-vite 产出的
  `out/main/index.js`（CJS），依赖链里含 ESM 包。用原生 node 跑**立刻**：

  ```
  Error [ERR_REQUIRE_ESM]: require() of ES Module .../client-sdk/index.mjs not supported
  ```

  连 `import { app } from 'electron'` 那一步都到不了。也就是说配置
  `runtime.json: {kind:"node"}` 会让**所有任务启动失败**，表现为反复短命退出
  直至熔断，用户无从归因。
- **这违反本变更自己的规范**：`runner-runtime`「运行时能力的如实告知」写着
  **MUST NOT 让它表现为任务启动后的莫名崩溃**，要「在选择时即告知」。
- **P6 的验收 5.3「手工验证：指定系统 Node 路径跑完一轮」从未做过**——做了就会发现。
- **已修**（2026-09-27）：
  - `resolveRuntimeSync` 对所有非 electron kind 回退默认并打印原因；
  - `/api/runtimes` 新增 `candidates[]`，逐个给出 `compatible` 与
    `incompatibleReason`（含**解除条件**，不是一句「不支持」）；
  - 删除从未被生产调用的 `deriveSpawnArgs`，并把那条**同义反复**的测试
    （断言 `entryScriptIndex === spec.args.length + 1`，即函数自己的公式）
    换成对真正承载性质的断言：四种 runtime 布局下 worker 都能解析出 `--mode`。

### 🟢 C2 · 熔断事件里的计数恒为 0（已随本轮修复）

`RestartPolicy.onExit` 在熔断分支里先把计数清零、再把已归零的字段读进返回值，
于是 `decision.sameCauseCount` / `anyCauseCount` 恒为 0——而它们会随
`circuit-breaker` 事件广播给界面，用来告诉用户「连续失败了几次」。
既有单测只断言 `getSnapshot()`（清零后的状态），恰好绕开了这个字段。已修并补断言。

### CR2 的「已核对，确认无问题」清单

| 核对项 | 结论 |
|---|---|
| `auth/access.guard.ts` 与全局守卫装配 | ✅ `APP_GUARD` 全局生效，新增端点自动继承；`@Public` 只放宽**令牌**，Host/Origin 仍强制校验；全仓只有 `/healthz` 标了 Public |
| 无生产消费方的导出（daemon / protocol / client-sdk / utils / mcp-server 全扫） | ✅ 仅 8 个，全部是显式的测试辅助（`resetDataSourceForTest` / `clearProbeCache` / `__test__` / `ALL_*_TOOL_NAMES`）或历史工具函数——**没有第二个 ownership 式的「写好了没接上」** |
| `ui-requests.service.ts` 的 abort 监听生命周期 | ✅ `{ once: true }` + resolve/reject 两条路径都显式 `removeEventListener`，无泄漏 |
| `ui-requests.service.ts` 的 leader/follower 连带 resolve/reject | ✅ 逻辑自洽；其超时型 flake 已随本轮改为条件等待 |
| `restart-policy.ts` 的恢复路径（健康运行 / 静默期） | ✅ 每次 exit 都检查，不是只在熔断后；阈值与退避封顶符合注释描述 |
---

## 七 · 复现附录

```bash
# 单测（当前全绿）
pnpm test:unit

# 覆盖率（当前红：73.23% < 80%）
pnpm test:coverage

# 在途变更进度
openspec list

# worker Electron 洁净度静态断言（当前通过，但未接入任何流水线）
node scripts/verify-p5-worker-clean.mjs --strict
```

daemon 端点探测（F1/F2 的证据来源）——起真实 daemon 后逐个打：

```bash
node -e "
const os=require('os'),fs=require('fs'),path=require('path');
(async()=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ggr-probe-'));
  process.env.GEEKGEEKRUN_RUNTIME_DIR=tmp;
  const {bootstrapDaemonService}=await import('./packages/daemon/dist/index.js');
  const h=await bootstrapDaemonService({version:'probe',lockFilePath:path.join(tmp,'daemon.lock'),keepAlive:true});
  const base='http://127.0.0.1:'+h.port, auth={authorization:'Bearer '+h.token};
  for(const [m,u] of [['POST','/api/sessions'],['GET','/api/config'],['GET','/api/schedules'],['GET','/api/logs/tail?lines=10'],['GET','/api/records/chat_records'],['GET','/api/records/job_library'],['GET','/api/tasks']]){
    const r=await fetch(base+u,{method:m,headers:{...auth,'content-type':'application/json'},body:m==='POST'?'{}':undefined});
    console.log(String(r.status).padEnd(4),m.padEnd(5),u);
  }
  await h.close(); process.exit(0);
})();
"
```

> 注：探测 `/api/records/<合法名>` 时若返回 500 且报 `NODE_MODULE_VERSION` 不匹配，
> 那是本机 better-sqlite3 的 ABI 与当前 Node 不一致（见 F10-h / CLAUDE.md 的 ABI 说明），
> **不是** 代码缺陷；先跑 `pnpm rebuild:better-sqlite3:node`。

### diff-scoped 审查（§五）的复现命令

```bash
# D10：UI 语法错误 —— 这两条现在都是红的
pnpm --filter geekgeekrun-ui typecheck
pnpm --filter geekgeekrun-ui build
```

```bash
# D1：包入口模块可解析性冒烟（H2 待办就是把它固化成测试）
node --input-type=module -e "await import('./packages/geek-auto-start-chat-with-boss/index.mjs')"
```

```bash
# D11：核对 Playwright 的 Browser 到底有没有 pages()
node -e "const s=require('fs').readFileSync('node_modules/playwright-core/types/types.d.ts','utf8');for(const n of ['Browser','BrowserContext']){const m=s.match(new RegExp('\\\\ninterface '+n+' extends EventEmitter \\\\{([\\\\s\\\\S]*?)\\\\n\\\\}'));console.log(n, /^  pages\(/m.test(m[1]))}"
```

```bash
# 变更面统计（§〇 的数字来源）
git diff --shortstat c4ebdb0..c6edbfc
git diff --name-status c4ebdb0..c6edbfc -- 'packages/**' | grep -vE '\.(test|spec)\.' | grep -vE '/(dist|node_modules)/'
```

### G/H 完成后的验证命令

```bash
# 整条 CI 流水线（与 .github/workflows/ci.yml 同顺序）
pnpm run verify:modules && pnpm run verify:worker-clean \
  && pnpm run verify:typecheck-ratchet && pnpm run test:unit \
  && pnpm --filter geekgeekrun-ui build
```

```bash
# 证明模块解析校验确实能看见失败：临时移走 D1 的文件，应当 exit 1 并指名道姓
mv packages/utils/puppeteer/local-storage.mjs /tmp/held.mjs
node scripts/verify-module-resolution.mjs; echo "退出码=$?"
mv /tmp/held.mjs packages/utils/puppeteer/local-storage.mjs
```

```bash
# 修掉一批类型错误后，下调棘轮基线
pnpm run verify:typecheck-ratchet --update
```

### F 组与 CR2 的复现命令

```bash
# E2E 全量（需桌面环境；先打包）
pnpm --filter geekgeekrun-ui build:unpack && pnpm test:e2e
```

```bash
# 复现「助手窗口在打包产物里加载不到渲染页」（修复前会打印 ERR_FILE_NOT_FOUND）
packages/ui/dist/mac-arm64/GeekGeekRun.app/Contents/MacOS/GeekGeekRun \
  --mode=messageBox --params-json='{"message":"diag"}'
```

```bash
# 核对 asar 里的产物布局与代码里拼的路径是否对得上
npx asar list packages/ui/dist/mac-arm64/GeekGeekRun.app/Contents/Resources/app.asar | grep -E "^/out/(main|preload|renderer)$"
grep -rn "renderer/index.html" packages/ui/src/main/features/*/window.ts packages/ui/src/main/window/mainWindow.ts
```

---

## 八 · 收尾（2026-09-27）

§四 的十组待办清完之后，「这次重构还剩什么」按三条线收尾。三条都做完了，本节记录
**做了什么、以及做的过程中发现了什么原先不知道的事**——后者才是这一节的价值。

### 八.1 台账回填：10 个归档变更的 tasks 逐条核实（`9485c2a`）

**问题**：归档时勾没勾、勾得对不对，此前没人验过。而 CLAUDE.md 明说
「实施进度的唯一事实来源是 tasks.md 的勾选框」——台账不准，`openspec list` 的
X/Y 就是假的，后续判断「哪些还没做」也就无从谈起。

**做法**：对 10 个归档变更的 **159 个条目**逐条回到代码核实。

**结果**：

| | 条数 |
|---|---|
| 核实确实做完了 | **109** |
| **确实没做，却被归档成做完了** | **50** |

50 条里 5 条够格立成缺陷条目，记为 KI-11..KI-15（当时编号 KI-10..KI-14，
本次因与既有 KI-10 撞号而整体后移）：落库失败处置策略从未定过、MCP 不是真会话、
熔断的「征询用户」整条链路未接通、写入端点无 workerId 校验、依赖下载仍用退出码 80。

**这件事本身的结论比那 50 条更重要**：`openspec validate --archived`
（CLAUDE.md 建议挂 pre-commit 的那条）此刻仍有 **7 个归档变更不过**——
它们就是「任务没做完就归档」的存量。这条校验没挂上，所以没人被拦住。

### 八.2 P6 运行时可插拔：把「不兼容」挡在选择时（`ced6be0`）

CR2 的 C1 已判定 P6「名义存在、实测完全跑不起来」。收尾时的处置不是硬修——
非 electron 运行时跑 worker 会 `ERR_REQUIRE_ESM`，那是依赖链的问题，不是几行能解的。
处置是**如实告知**：`getRuntimeIncompatibility(kind)` 对每种不兼容的运行时给出原因
（含解除条件），选择时就拒绝，而不是让任务起来之后崩掉再去猜为什么。
同时删掉了从未被调用的 `deriveSpawnArgs`。

这条与 §八.4 的开机自启是同一个判断：**宁可说「不行，因为 X」，也不要假装行。**

### 八.3 蓝图剩余三项功能（`2632154` / `6682bab` / `919f6cb` / `373c985`）

| 变更 | 落点 | 刻意做小的地方 |
|---|---|---|
| `daemon-config-api` | 配置读写收敛到 daemon HTTP（白名单 + 路径穿越校验 + 原子写 + `config-updated` 广播） | 凭据类 storage 文件**刻意不进白名单**；守护进程不可达时界面**退化为直接落盘且不静默** |
| `schedules-engine` | 60s 扫描、到点起任务、owner 为 `schedule:<id>`；配套解封 MCP 对应工具 | 固定间隔不做 cron；**错过不补跑**；**先顺延 nextRunAt 再 spawn**（反过来会变成连续启动） |
| `autostart-on-login` | 登录项开关，落在左侧导航「全局设置」组 | 开发态**显式不可用**（注册的会是 Electron 自身二进制）；set 后**回读系统实际状态**，不回显入参；**不另存一份开关状态** |

**过程中发现的三件事**（都不在原计划里）：

1. **三个变更都带 `skip_specs: true`**——建起来时就被标成「没有规范增量」。
   但它们是实打实的行为变更，这样归档等于**主 spec 里查不到这三块能力**，
   后续变更重取 delta 时也看不见。补了 5 份 delta 才归档。
2. **两条「决定不做」被留成了未勾选的任务**（preload 直连、调度改走 ConfigService）。
   「决定不做」不是「还没做」——留着空勾选框会让 `validate --archived` 永远拦住它们。
   改成非任务的说明块，理由原样保留。
3. **KI 编号撞号**：台账回填新增的条目与既有 KI-10（find-chrome-bin）重号，
   而后者被一个归档变更的 tasks 引用过。后移新条目，并把 find-chrome-bin
   那条补进表格（它此前只有正文、没进索引表）。

### 八.4 顺带修掉的规范缺陷：三份主 spec 的 delta 从未生效（`e7f6896`）

归档前扫主 spec 时发现的，**不在任何清单里**：`9c3da17`（归档
`standalone-assistant-modes`）把 delta **原样追加**到了三份主 spec 末尾，
而不是就地替换同名 requirement。

危害不是「重复了一段」。`openspec` 自己的校验说得很清楚：主 spec 只解析
`## Requirements` 段内的内容，delta 头会**截断**解析——这三条 MODIFIED
**从归档那天起就是不可见的**，validate / list / archive 一律看不到，
后续变更基于主 spec 重取 delta 会拿到被替换掉的旧版本。

修法是把泄漏段的 requirement 块（正文 + 全部 scenario）就地替换掉同名旧块。
内容零丢失——新增的三条 scenario 现在才第一次真正进入主 spec。

> **这是 CLAUDE.md 里「归档会让未落地的 delta 失效」那一节的反面案例**：
> 那节讲的是归档**之后**要给别的变更做 rebase；这里是归档**本身**没做对。
> 两者的共同根因是 delta 合并全靠手工，没有任何东西会在合错时告诉你。
> 挂上 `openspec validate --specs --strict` 能拦住它——但见下面的 KI-16。

### 八.5 收尾后的状态

**已全部完成**：§四 待办十组（G/H/A/I/B/C/D/E/J/F）· 蓝图三项功能 · 台账回填 ·
P6 处置 · 主 spec 结构修复。

**仍未完成（1 项）**：`fix-block-set-dedup` 的 **4.9 Windows 专项**
（`taskkill /T` 整树终止、锁文件竞态）。macOS 上做不了，该变更因此标注
「不具备合并条件」，暂留 `changes/`。**这是唯一需要另一台机器的事。**

**规范工件侧的两笔存量**（不影响行为，但让「全绿」这个信号失效）：

- `openspec validate --archived`：**7 个归档变更不过**——存量的「任务没做完就归档」，
  即 §八.1 那 50 条的载体。
- `openspec validate --specs --strict`：**10/18 不过**——全部是 baseline 归档时留下的
  `TBD` Purpose 占位（KI-16）。纯文档工作，可单独成一个 change。

两条都建议挂进 CI 或 pre-commit——**不挂上，同类问题还会再发生一次**：
§八.1 的 50 条、§八.4 的 delta 泄漏，都是「有校验能拦、但没人跑」造成的。

**收尾之后又发现并修掉的四条**（见 §八.6）。其中 KI-17——开发模式下派生助手窗口得到的是 Electron
自带的欢迎页。P5 引入的入口参数环境变量 `GEEKGEEKRUN_APP_PATH` **从来没有写入方**，
而守护进程读不到就回落成空数组；打包模式恰好不需要入口路径，所以 E2E 全绿、
问题只在开发态出现。这是本文反复点名的那个形状——「两侧各自都有测试、
中间那根线没人测」——的又一例，且是**用户实际运行时才暴露**的一例。

**代码侧未修的缺陷**：KI-11..KI-15 五条（详见 `openspec/KNOWN-ISSUES.md`），
其中 KI-13（熔断只有「熔断」没有「征询」，实际是静默自动重启）与 KI-12（MCP 不是真会话，
硬杀时任务成孤儿）两条值得优先——它们都是「规范承诺了、代码只做了一半」，
而不是单纯的小 bug。

### 八.6 跑一遍应用，比整份静态评审多找出四个缺陷

收尾之后用户在开发态实跑了一次「自动开聊」，走到 cookie 失效需要拉登录助手那一步，
连撞四个缺陷。它们**全都是 P5「助手独立模式」的装配缺口**，而本文前面
一千多行的状态审查 + diff 审查**一个都没发现**：

| | 缺陷 | 为什么静态评审看不见 |
|---|---|---|
| KI-17 | 派生出的 Electron 没有入口路径，弹出自带欢迎页 | 环境变量 `GEEKGEEKRUN_APP_PATH` 无写入方。**打包模式恰好不需要它**，E2E 全绿 |
| KI-18 | `ipcMain.off(channel)` 少传 listener 必抛，三个 handler 一个没注册上 | TS 报了（TS2554 ×4），但落在类型棘轮基线里；单测的假 ipcMain 比真货宽松 |
| KI-19 | 独立进程没注册公共 IPC，`write-storage-file` 无 handler | 两边各自都有测试，**中间那根线没人测** |
| KI-20 | 独立模式保存后不关窗，进程不退出、任务永远挂着 | 同上 |

四条的共同形状，正是本文反复点名的「**写好了没接上**」，但多了一层：
**它们都只在开发态或只在某条真实路径上暴露**。
`coverage.exclude`、类型棘轮基线、比真货宽松的测试替身、
以及「打包模式恰好不需要」这种巧合，各自挡住了一条。

由此得到一条本文此前没有的结论——**应当把「开发态手动跑通一遍主流程」
列入验收门槛**。现有六条门槛（三个 verify + 单测 + 覆盖率 + 构建 / E2E）
全部是自动化的，而这四条里有三条自动化门槛结构性地看不见：
E2E 跑的是打包产物（KI-17 在那儿本就正确），单测的替身比真实 Electron 宽松
（KI-18、KI-19）。**一次人工走查的信息量，在这次超过了整轮静态评审。**

副产物：类型棘轮基线 121 → 117。KI-18 那四条 TS2554 被真正修掉了，
不是被豁免——这也提醒基线的含义是「不许涨」，不是「已经看过」。

