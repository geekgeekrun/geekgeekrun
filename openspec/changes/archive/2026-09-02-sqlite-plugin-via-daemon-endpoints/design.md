## Context

当前状态：daemon 已提供 `/api/records/` 读取端点（`queryRecords` 分页查询、`saveAndGetCurrentRunRecord` 创建 runRecord），但所有写入仍由 worker 进程内的 sqlite-plugin 直连 TypeORM DataSource 完成。sqlite-plugin 的 `handlers.ts` 里 8 个写入函数（`saveJobInfoFromRecommendPage`、`saveChatStartupRecord` 等）直接调用 `entityManager.save()`/`entityManager.upsert()`。

约束：
- sqlite-plugin 是 puppeteer-extra 风格的插件，`apply(hooks)` 注册 hook 后，回调是同步路径（puppeteer hook 触发时不能等太久）
- 守护进程与 worker 进程同机通信，延迟 < 1ms
- 数据比对逻辑（ChangeLog 去重）目前在 sqlite-plugin handlers 里实现，迁入 daemon 时不能改语义

## Goals / Non-Goals

**Goals:**
- sqlite-plugin 重写为纯 HTTP 客户端：不依赖 typeorm、better-sqlite3、reflect-metadata 任何原生模块
- daemon 新增 8 个 POST 写入端点，把 sqlite-plugin handlers 里的数据比对逻辑原封不动搬过去
- 守护进程不可达时 worker 不崩溃（同步重试 1 次，超时 3s/次）
- 数据一致性：守护进程独占数据库

**Non-Goals:**
- 不改变 hook 契约（sqlite-plugin 仍是 puppeteer-extra 风格，`apply(hooks)` 的调用方式不变）
- 不改变数据比对逻辑（ChangeLog 去重规则、关键字段比对函数 `getBossInfoIfIsEqual` 等**语义不变**）
- 不做写入端点的异步队列（MCP 端点也不需要）
- 不实现"本地缓冲异步补写"（这个复杂度不值得加，P8 已明确降级策略）
- CLI 链路的改造范围仅限 `daemon-main.mjs` 的 sqlite-plugin 接入方式，不涉及 CLI 自身的执行流程

## Decisions

### D1: 降级策略——同步阻塞重试 1 次，失败即放弃，记录 daemon 日志

**选择**：`fetch()` 超时 3s → 重试一次 → 两次都失败 → 静默放弃（worker 继续跑），daemon 收到请求但无法处理时它自己记日志。

**备选方案**：
- A) 阻塞重试多次（指数退避）——代价是拖慢 hook 回调路径，puppeteer hook 不应被阻塞太久
- B) 本地缓冲异步补写——需要 worker 侧持久化缓冲队列文件，复杂度飙升，守护进程一直挂着的话缓冲也没用
- C) 静默丢弃 + 守护进程侧兜底——守护进程侧无从知道"有写入被丢了"，因为请求根本没到达它

**理由**：守护进程不可达的场景极其罕见（守护进程空转会自退出但 worker 会先死；守护进程被手动杀也意味着 UI 关了）。偶尔丢失一两条落库记录的后果远小于 worker 因等待数据库而卡死。

### D2: daemon 侧数据比对逻辑**原封不动**迁入

**选择**：把 `handlers.ts` 里的比对函数（`getBossInfoIfIsEqual`、`getCompanyInfoIfIsEqual`、`getJobInfoIfIsEqual`）连同 ChangeLog 写入逻辑**完整复制**到 daemon 的 `src/data/` 目录下，作为独立的 service。sqlite-plugin 不再持有这些逻辑。

**备选方案**：让 daemon 直接 import sqlite-plugin 的 handlers——但 sqlite-plugin 即将不再 import typeorm，它的 handlers 也会被删掉，import 反过来不可行。

**理由**：数据比对逻辑涉及到对 Puppeteer 爬取对象的字段级语义理解（如 `postDescription` 先经空白归一化再比较），这些**必须**在写入侧。把它留在 sqlite-plugin 但让 sqlite-plugin 变成纯 HTTP 客户端是自相矛盾。迁入 daemon 是唯一一致的选择。

### D3: 写入端点的请求体里不再包含 entity 字段名，而是业务 payload 直接透传

**选择**：sqlite-plugin 做 parseSalary/parseCompanyScale 这些加工后，把结果连同原始对象一起发给 daemon；daemon 用收到的数据直接 upsert 对应实体。不在传输层做字段名映射——保持 handlers 原来读什么字段、现在还读什么字段。

**理由**：避免在 sqlite-plugin 和 daemon 间重复维护一份字段名映射表。sqlite-plugin 的 `utils/parser.ts` 保留（worker 侧仍需 parse），daemon 的 service 接收已经过 parse 的数据结构。

### D4: worker 连接 daemon 端点——通过环境变量拿到 port/token

**选择**：daemon 启动时把自己的 `DAEMON_PORT` 和 `DAEMON_TOKEN` 写入环境变量（或 worker 的启动参数），sqlite-plugin 构造时从同一份环境变量读。复用 launch-daemon.ts 已经建立的机制。

**备选方案**：sqlite-plugin 自己去读锁文件——锁文件路径在运行时可能不可知，环境变量更直接。

## Risks / Trade-offs

**[风险] HTTP 端点引入额外网络延迟（同机 ~0.1ms）** → 守护进程和 worker 同机，puppeteer hook 回调路径对 ~0.1ms 的额外开销可忽略。如果后续发现热路径需要优化，可以把请求改成批量聚合（同一 tick 内多个 hook 合并为一次请求），但现在不需要。

**[风险] 守护进程重启期间 worker 的写入全部丢失** → 守护进程极少重启，重启时 worker 也会被 kill（进程组清理）。最坏情况是守护进程被 kill 后在 worker 还在跑的窗口内——但这个窗口实际上由"守护进程死 → 全员死"的清理规则封口了。

**[风险] daemon 的 `/api/records/*` 写端点目前不存在，需要新建** → 已有 `RecordsController` 骨架，扩展 POST 路由即可。数据比对逻辑从 sqlite-plugin 搬过来，**不改变语义**。

**[风险] sqlite-plugin 不再依赖 better-sqlite3 后，workspace 依赖要清理** → 在 `packages/sqlite-plugin/package.json` 里把 `typeorm`、`better-sqlite3`、`reflect-metadata` 从 dependencies 移到 daemon 的 dependencies。这是一次干净的依赖搬家。

## Migration Plan

这是一次破坏性变更但不需要滚动部署——worker 进程要么用旧 sqlite-plugin（直连 DataSource）要么用新 sqlite-plugin（HTTP 客户端），不会共存于同一次构建。

步骤（见 tasks.md）：
1. daemon 侧新建 8 个写端点 + 搬入数据比对逻辑
2. sqlite-plugin 重写为 HTTP 客户端
3. CLI 链路同步
4. 跑全量测试 + grep 验证无残留 TypeORM import
5. 清理 workspace 依赖

回滚：git revert 即可，因为旧 sqlite-plugin 完全可以和新 daemon 共存（daemon 同时接受直连和 HTTP 写入）。

## Open Questions

**落库失败后，守护进程日志怎么记？** sqlite-plugin 会在请求失败时打印 `[sqlite-plugin] write failed: /api/records/job-info`，但 daemon 收到的是成功的或已经过一次重试后的请求。要不要让 daemon 侧也加一条"某 worker 发来的写入失败了"的日志？——可以实现但优先级低，先在 sqlite-plugin 侧 log 就够了。

**workerId 归属校验要不要做？** 守护进程的 session registry 可以知道哪个 workerId 属于哪个 MCP 会话。但 sqlite-plugin 是 worker 进程自己调的，它带的 workerId 就是自己的，伪造自己的没意义。可能的风险是一个 worker 调另一个 workerId——但这也没什么实际危害（只是多写一条记录）。**当前方案**：做 workerId 归属校验（spec 里已经列了），但实现上只要检查 workerId 是否在 daemon 的 workers Map 里就行，不需要精确到会话归属。

## 2026-11-22 复核记录

- **D1 已落地（与原文的差异见下）**：`daemon-client.ts` 现在每次尝试独立 3s 超时，
  失败后等 100ms 重试一次，两次都失败只 `console.warn` 并返回 `null`，不抛异常。
  策略选择为「**丢弃并记录**」，理由与实现写在文件头注释里。
- **端点来源的偏离**：实际从锁文件 `run/daemon.lock` 读端口/令牌，而不是环境变量
  `GEEKGEEKRUND_DAEMON_PORT/TOKEN`。锁文件方案更好——daemon 重启后端口与令牌会变，
  环境变量会拿到旧值；因此 tasks 3.2 的环境变量注入作废。
- **守护进程侧日志（Open Question 的实际选择）**：不新增 daemon 侧「某 worker 写入失败」
  日志。请求根本没到达 daemon 时它也无从知道；sqlite-plugin 侧的一条 warn 已包含
  方法、路径与失败原因，足够定位。
- **workerId 归属校验（Open Question 的实际选择）**：**没有实现**。当前边界是回环绑定
  + 令牌；一个 worker 伪造另一个 workerId 的后果仅限于多写一条记录，精确到会话归属
  也没有实际收益。该偏离已记为 KI-14，不假装已做。
