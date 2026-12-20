## Context

动机见 `proposal.md - Why`；本变更是 `docs/geekgeekrund-refactor-blueprint.md` 的 P4，前置为 P1（HTTP 端点）与 P2（令牌与会话）。

现状核对：

| 事实 | 位置 | 影响 |
|---|---|---|
| 8 个查询导出 + 1 个写入 | `utils/db/index.ts`（`export const` 共 8 项，其中 `saveAndGetCurrentRunRecord` 是写） | 端点清单就是这 9 项，不多不少 |
| `_uuid` 与 `_callbackUuid` 同构 | `createWorkerPromise()` vs `connect-to-daemon.ts` | 两套手写配对，HTTP 之后都不需要 |
| 6 个纯查询 IPC handler | `ipc/index.ts:303-319`、`414` | 主进程中转层，随本变更消失 |
| 同一库被 6 方打开 | `grep initDb(` + `new SqlitePlugin(` 共 6 处 | 本变更收敛其中一方（DB worker 线程），worker 写入方留到 P8 |
| 守护进程当前**无原生依赖** | P1 design D7 明确写了「MUST NOT 依赖 better-sqlite3」 | 本变更要打破这条约束，因此必须同时接管双 ABI 处理 |

## Goals / Non-Goals

**Goals:**
- 界面的数据读取完全不经 Electron IPC，为浏览器化扫清数据面障碍。
- 删掉一整条手写的请求—响应配对实现（`_uuid`）。
- 中间态（一写多读 + WAL）被明确写进 spec 并指明终点，而不是变成无人记得的技术债。

**Non-Goals:**
- 不改任何查询的返回结构、字段名、分页或排序语义。
- 不动 worker 的写路径与 `sqlite-plugin` 的 hook 契约（P8）。
- 不引入缓存、不做查询合并、不换 ORM。
- 不把控制面（启动/停止任务、开窗口）一起搬走——那是另一回事，且风险特征完全不同。

## Decisions

### D1：等价性优先于一切，比对要在删除之前做

8 个查询里每一个都有分页默认值、排序字段、以及 TypeORM 特有的空值/关联处理。这些细节没有文档，唯一的事实来源是 `db/worker/index.ts` 的实现本身。

因此顺序必须是：**先让 HTTP 端点跑起来 → 用同一份 fixture 库比对新旧两条通道的输出 → 逐字段一致之后才删旧通道**。反过来做（先删再修）会让每一个差异都变成「界面上数据不对」的模糊报障。

比对 MUST 是自动化的（一个把两条通道跑一遍并 diff 的测试），不能靠人眼看几页。

### D2：渲染层不读锁文件，由 preload 注入

锁文件里有令牌。让渲染层去读它意味着渲染层要有文件系统访问权，这与 Electron 的隔离模型相悖，也与「将来这段代码要跑在浏览器里」直接冲突——浏览器里根本没有锁文件。

因此发现服务是**主进程的职责**：主进程读锁文件，经 preload 把 `{ endpoint, token }` 注入渲染层。浏览器化之后，这一步换成别的令牌分发方式（登录、URL 片段、后端下发），而渲染层代码不用改。

这条决定的价值在浏览器化那天才完全兑现，但现在不这么做，那天就要回头改所有数据页。

### D3：守护进程引入 `better-sqlite3`，必须同时接管双 ABI

P1 特意让 `packages/daemon` 保持无原生依赖，就是为了避开 `CLAUDE.md` 记的那套麻烦：`better-sqlite3` 不是 N-API，Electron 与 Node 需要各自 ABI 的二进制，同一份 `node_modules` 无法兼容两者。

本变更必须打破这条约束。守护进程今天跑在 Electron 里，所以它需要 electron ABI——与 `pnpm dev` / `build:unpack` 的既有处理一致。但 P6 之后 runner 可能跑在 Node/Bun/Deno 上，**守护进程本身仍是 Electron**，所以这里不会变复杂。需要确认的是：新增的这份依赖是否被 `electron-builder install-app-deps` 覆盖到。

**备选：守护进程不直接连库，转发给一个独立的 db 进程。** 拒绝——那等于把刚删掉的 worker_threads 通道换个形式再造一遍，且多一次跨进程往返。

### D4：那一处写入跟着读一起搬，不留尾巴

`saveAndGetCurrentRunRecord()` 是「只读通道」里唯一的写入（现有 spec 专门为它写了一条 scenario）。如果本变更只搬读、把这一处写留在原地，就必须为它单独保住整个 worker_threads 通道——收益归零。

所以它跟着走。它也确实属于守护进程该做的事：创建运行记录本来就是启动任务的一部分。

### D5：控制面暂不动

启动/停止任务、打开助手窗口、检查更新这些仍走 `ipcRenderer.invoke`。它们与数据查询的风险特征完全不同——数据查询是纯函数式的读，等价性可以自动比对；控制面涉及窗口、进程与用户交互，等价性只能靠 E2E。

混在一起做会让本变更的验收失去焦点。控制面的迁移随 P5（助手 `--mode`）与浏览器化一并考虑。

## Risks / Trade-offs

- **[等价性差异表现为界面数据错乱]** → 本变更最主要的风险。缓解是 D1 的强制顺序 + 自动化 diff 测试。**特别注意** TypeORM 的 `findAndCount` 在有关联查询时的计数语义，以及 `order` 字段在视图实体上的行为——这两处最容易在换实现时悄悄改变。
- **[守护进程引入原生模块后打包出问题]** → 由 D3 接管；验收口径与 P1 一致：`build:unpack` 后跑 E2E 并实际查询一次数据页，而不是只看 `pnpm dev`。
- **[中间态被遗忘]** → 「一写多读 + WAL」已写进 `data-persistence` 的 requirement 正文，并明确标注「MUST 在后续变更中收敛，MUST NOT 无限期停留」。这比在代码里留 TODO 有效。
- **[WAL 带来的新文件]** → 开启 WAL 后会多出 `-wal` / `-shm` 文件。备份、清理、以及 E2E 的运行时目录隔离都要考虑到它们，否则会出现「删了 db 但 wal 还在」的诡异状态。
- **[令牌进入渲染层]** → 渲染层拿到令牌后，任何被注入的脚本都能用它访问守护进程。这是浏览器化的固有代价；缓解手段是 P1 已有的来源校验与回环绑定，以及令牌一进程一换。

## Migration Plan

1. 守护进程接入数据库（含 ABI 处理），实现 9 个端点。
2. **写比对测试**：同一 fixture 库，新旧两条通道逐字段 diff，全绿。
3. `client-sdk` + preload 注入，渲染层数据页逐个切到 SDK。
4. 全部切完并 E2E 绿之后，才删除 `utils/db/` 与 6 个 IPC handler。

**回滚**：第 3 步之前随时可回滚（旧通道还在）。第 4 步之后回滚需要恢复整个目录，因此第 4 步必须在前三步全绿之后单独提交。
