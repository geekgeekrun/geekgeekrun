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
| 本次逐行或抽段读过的 | **19**（约 10%，清单见下） |

两个直接后果，看本文时要记住：

1. **每条发现都有实证，但不是从「这次改了什么」推出来的**，而是从「现在什么是坏的」
   推出来的。所以本文**不区分**问题是本轮重构引入的、还是更早就存在的 ——
   例如 F1 的 `POST /api/sessions`，未考证它在 P1 之前是否存在过。
2. 未读的 167 个变更文件（`ui` 68 · `daemon` 48 · `sqlite-plugin` 23 · `utils` 9 …）
   只被覆盖率报表扫过「有没有测试」，**没有被扫过逻辑对不对**。

若需要「这轮重构究竟改坏了什么」这个角度的答案，得另做一次 diff-scoped 评审
（见待办 F-CR3）。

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

### 1.2 剩余在途（均刚立项，几乎未动工）

```
daemon-config-api      3/17 tasks
schedules-engine       3/19 tasks
autostart-on-login     1/9  tasks
```

这三项由 `c6edbfc` 一次性立项，勾掉的都是「读现状 / 写 delta」这类计划性任务，
**没有任何运行时代码落地**（已 grep 确认：daemon 无 config / schedules / logs 控制器）。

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
| `pnpm test:coverage` | ❌ **红** | 行覆盖 **73.23%**，门槛 80%，`exit 1` |
| `pnpm test:e2e` | 未跑 | 需 `build:unpack` + 桌面环境 |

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

### A · 立刻修：主流程阻断（建议新变更 `fix-session-register-and-owner-wiring`）

- [ ] **A1** 定夺 `user-process-register` 的归宿：daemon 补 `POST /api/sessions` 建会话并
      返回 sessionId，**或**删除该消息类型与两个调用点。（F1）
- [ ] **A2** 给 `runCommon()` 与 `OPEN_SETTING_WINDOW/index.ts:98` 的 `.then` 加错误处理 ——
      守护进程不可达时要有明确的用户可见反馈，不能变成 unhandled rejection。（F1）
- [ ] **A3** `connect-to-daemon` 的 `start-worker` 映射带上 `owner` / `persistent`。（F4）
- [ ] **A4** `events-server.ts` 的 `close` **与**心跳判死 `terminate()` 两处，
      都调用 `takeAllOwnedBy(sessionOwner(sessionId))` 并逐个 `stopTask`。（F3）
- [ ] **A5** 集成测试：断开 WS ⇒ 该会话的非 persistent 任务在 N 秒内消失、detached 任务存活。（F3/F4）
- [ ] **A6** 契约测试 **T-1**：不 mock 传输层，起真实 daemon 跑一遍
      `connect-to-daemon` 的**全部** 8 条 type 映射，断言无 4xx/5xx。这是 F1 逃逸的直接原因。

### B · 立刻修：MCP 面（建议新变更 `fix-mcp-tool-endpoint-contract`）

- [ ] **B1** `daemon-client.ts:158` 的查询名改为 `autoStartChatRecord` / `jobLibrary`
      （并顺带确认工具语义要的到底是哪个视图）。（F2）
- [ ] **B2** `daemon-client.ts:162` 的 `/api/records/job/:id` → `/api/records/job-history/:encryptJobId`。（F2）
- [ ] **B3** 把依赖未落地端点的 5 个工具（`get_config` / `update_config` / `list_schedules`
      / `upsert_schedule` / `tail_logs`）从工具注册里摘出，用特性开关挂起，
      等 `daemon-config-api` / `schedules-engine` 落地再挂回。（F2）
- [ ] **B4** 回归测试 **T-2**：遍历 `ALL_TOOL_NAMES`，对真实 daemon 逐个调用，
      断言返回不以 `Error:` 开头 —— 兑现 `redactor.ts:7` 里那句一直没实现的承诺。（F2）

### C · 测试可信度（建议新变更 `restore-coverage-gate`）

- [ ] **C1** `mcp-integration.test.ts` 改为从 daemon **源码**导入（或加 vitest alias），
      消除 dist/src 双模块实例。（F6）
- [ ] **C2** 给 `task-manager.service.ts` 补直接单测：启动、停止（含 8s 升级强杀）、
      重启熔断、「停止先于启动」竞态。（F6）
- [ ] **C3** 给 `features/*/ipc.ts` 与 `features/*/standalone.ts` 补测试；
      `features/*/window.ts` 显式进 `coverage.exclude` 并逐项注明理由。（F9）
- [ ] **C4** 清理 `vitest.config.ts` 里 `pm` / `run-core-*` 的 include/exclude 与失效注释；
      「双模块实例稀释覆盖率」那段经验挪到 C1 处留档。（F7）
- [ ] **C5** 让 `pnpm test:coverage` 重新过 80% 门槛。**不允许通过下调门槛达成**；
      若某类文件确实该排除，逐项写理由。（§2）
- [ ] **C6** 测试期静音 `UiRequestsService` 的 DEBUG 日志。（F10-i）

### D · 兜底与工装

- [ ] **D1** 让 taskId 出现在被派生进程/浏览器的**命令行**里（与 `init-browser.mjs` 对齐），
      并加断言锁住；否则 `killProcessesMatching` 这道兜底会再次悄悄退化。（F5）
- [ ] **D2** `verify-p5-worker-clean.mjs` 加 npm script + 接入 CI；
      注释里写明「检查面 = flow 模块，不含 Electron 进程入口」。（F8）
- [ ] **D3** 澄清并记录「worker 纯 Node 化」的实际边界：`main/index.ts` 仍 `import { app }`，
      P6 的 runtime 可插拔在什么前提下成立。（F8）

### E · 整洁度（可合并成一个 `chore` 提交）

- [ ] **E1** 删 `shared/state.js` 的 `userProcessClients`。（F10-a）
- [ ] **E2** `connect-to-daemon.ts` 的 `wasConnected` 改为 handler 内局部量。（F10-b）
- [ ] **E3** 更新 `session-registry.ts` 的过期 P1/P2 注释。（F10-c）
- [ ] **E4** `records.controller.ts` 的 6 个 `any` body 换 DTO + ValidationPipe。（F10-d）
- [ ] **E5** `killProcessesMatching` 加 marker 字符集白名单。（F10-e）
- [ ] **E6** 修 `task-manager.service.ts:345-348` 缩进；确认 lint 覆盖 daemon 包。（F10-f）
- [ ] **E7** 删 `packages/` 下三个空目录及其 stale `node_modules`。（F10-g）
- [ ] **E8** 统一 Node 版本（本机切回 v20.16.0，或评估把 volta 钉子升到 v24 并同步 CI/打包）。（F10-h）

### F · 待排期（原有 backlog）

- [ ] **F-KI2** KI-2 block-set 键身份统一为 `encryptBossId`（唯一有用户可见后果的历史缺陷）
- [ ] **F-KI3..9** 其余 KNOWN-ISSUES 条目按需转变更
- [ ] **F-E2E** 在具备桌面环境的机器上跑一遍 `pnpm test:e2e`，并在 Windows 上验证
      `taskkill /T` 与锁文件竞态 —— 这两项在 macOS 上无法验证，不跑不算完成
- [ ] **F-CR2** 第二轮评审：按 §〇 的「未审阅」表推进，建议顺序为
      `daemon/src/auth/authorize.ts`（安全边界）→ `daemon/src/ui/ui-requests.service.ts`
      → `daemon/src/runtime/**` → RestartPolicy 熔断状态机 → `geek-auto-start-chat-with-boss/index.mjs`
- [ ] **F-CR3** diff-scoped 评审：逐包过 `c4ebdb0..c6edbfc` 的 186 个变更源码文件，
      回答本文回答不了的问题——「哪些问题是这轮重构引入的」。建议按包切分多次进行
      （ui 68 / daemon 48 / sqlite-plugin 23 为大头），不要一次做完

---

## 五 · 复现附录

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
