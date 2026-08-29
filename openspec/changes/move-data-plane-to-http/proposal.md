## Why

同一个 `public.db` 今天被**六个入口各自独立打开**：CLI 核心、UI 自动开聊主流程、LLM 用量日志、站点注入、已读不回提醒、设置窗的 DB worker 线程——且多数是写入方。现有 spec 已经如实写下了这个事实与它的后果：「数据一致性 SHALL 依赖 SQLite 的文件级锁，而非单一连接的『单写多读』」。这不是设计，是现状的记录。

同时，UI 的读路径绕了一大圈：渲染进程 `ipcRenderer.invoke` → 主进程 IPC handler → `createWorkerPromise` 生成 `_uuid` → `worker_threads` 线程 → TypeORM。其中 `_uuid` 配对与守护进程侧的 `_callbackUuid` **完全同构，只是载体换成了 `MessagePort`**——同一套请求—响应语义在这个仓库里被手写了两遍。

P1 已经把 HTTP 装上了。本变更是 P4：**把 UI 的读路径搬到 HTTP，删掉 `worker_threads` 这条通道**，`_uuid` 配对随之消失；渲染层经 client-sdk 直连守护进程，主进程从此不再当数据中转。

这一步做完，「UI 搬进浏览器」就只剩「怎么分发令牌」一个问题——因为渲染层要的数据已经全部来自 HTTP，而不是 Electron IPC。

## What Changes

- **新增查询端点**：`/api/records/*` 承接现有 8 个查询（开聊记录、标记不合适记录、职位库、公司库、BOSS 库、按 encryptId 查职位历史等），分页与排序语义**逐条照搬** `db/worker/index.ts` 的 TypeORM 实现，不做「顺手优化」。
- **删除 `worker_threads` DB 通道**：`utils/db/index.ts` 与 `utils/db/worker/index.ts` 整体移除，`initDbWorker` / `createWorkerPromise` / `_uuid` 配对一并消失。
- **主进程不再中转数据**：`ipc/index.ts` 中 6 个纯查询 handler（`get-auto-start-chat-record` 等）移除；渲染层改经 client-sdk 直连。
- **新增 `@geekgeekrun/client-sdk`**：封装「读锁文件拿 endpoint + token → 发 HTTP / 连 WS」。Electron 下由 preload 注入 endpoint 与 token（渲染层**不直接读锁文件**——那是主进程的职责，渲染层拿到的只是一个已经装配好的客户端）。
- **那一处写入例外单独处理**：`saveAndGetCurrentRunRecord()` 是这条「只读」通道里唯一的写入（`run-common.ts` 启动任务前取 `runRecordId`）。它随读路径一起搬到 HTTP，由守护进程执行写入——这样删掉 worker 线程时不留尾巴。
- **守护进程成为主要的库访问方，并开启 WAL**：本变更后守护进程独占 UI 侧的读与这一处写；**worker 的写路径暂时保留直连**（它们经 `sqlite-plugin` 的 tapable hook 写库，改造会牵动 hook 契约与 CLI 链路，属 P8）。中间态因此是「一写多读 + WAL」，这是一个**必须写进 spec 的、有明确终点的过渡状态**，而不是含糊地带。
- **不做**：不改任何查询的返回结构与分页语义；不动 worker 的写路径；不改 `sqlite-plugin` 的 hook 契约；不引入新的 ORM 或缓存层。

## Capabilities

### New Capabilities
（无）

### Modified Capabilities

- `daemon-service`: 新增数据查询端点的契约——查询集合、分页语义与「返回结构与迁移前逐字段一致」的等价性要求。
- `process-management`: 「UI 只读数据库的 worker_threads 通道」requirement 整条移除，由 HTTP 端点取代；「UI 主进程 ↔ 渲染进程 IPC 与守护广播转发桥」requirement 收窄——主进程不再承担数据查询的中转。
- `data-persistence`: 「TypeORM DataSource 初始化」requirement 更新——同一文件的并发打开方从「六个入口且多为写入方」收敛为「守护进程 + 尚未迁移的 worker 写入方」，并 SHALL 开启 WAL；该中间态的终点明确指向后续变更。
- `desktop-app`: 「Pinia 轮询状态与渲染-主进程通信」requirement 更新——数据查询不再走 `ipcRenderer.invoke`，改经 client-sdk 直连守护进程；任务列表与更新检查等控制面暂不变。

## Impact

- **新增**：`packages/client-sdk/`；`packages/daemon/` 的查询模块（含 TypeORM 依赖与 `better-sqlite3`——**这会让守护进程首次引入原生模块，须按 `CLAUDE.md` 的双 ABI 规则处理**）。
- **删除**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/`（整个目录）。
- **改动**：`packages/ui/src/main/flow/OPEN_SETTING_WINDOW/ipc/index.ts`（移除 6 个查询 handler）、`packages/ui/src/main/features/run-common.ts`（`saveAndGetCurrentRunRecord` 改走 HTTP）、渲染层各数据页与 `preload`（注入 endpoint/token）。
- **风险**：中高。等价性是主要战场——8 个查询的分页、排序、字段名、空值处理都必须逐条比对，任何一处「顺手改好」都会表现为界面上的数据错乱。另一处是守护进程引入 `better-sqlite3` 后的 ABI 问题。
- **验收信号**：同一份 fixture 库，HTTP 结果与旧 `worker_threads` 通道**逐字段一致**。这条比任何单元测试都重要，应在删除旧通道**之前**跑通。
- **前置**：P1（HTTP）、P2（会话与令牌分发路径）。
- **后续解锁**：UI 浏览器化的最后一块拼图；P7（MCP 的数据查询工具直接复用这些端点）。
