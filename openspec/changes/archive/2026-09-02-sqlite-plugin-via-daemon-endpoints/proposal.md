## Why

P8 `retire-legacy-jsonl-protocol` 归档时留下了最后一个中间态：**worker 进程里的 `sqlite-plugin` 仍然直接 `initDb()` 打开数据库文件写库**。蓝图在 05 节第 2 条已经明确点出这个缺口——"中间态是 worker 直连写 + WAL，daemon 独占读"。现在 daemon 已经提供了完整的 HTTP API（进程内真 Nest 跑通、单例锁、WS EventHub、MCP 消费方都有了），没有任何技术理由再让 worker 保持第二份 better-sqlite3 连接。

收敛后收益直接映射到三个层面：
1. **部署简化**：worker 进程不再需要安装 `better-sqlite3` 原生模块——这是 Electron 跨平台分发最脆弱的环节，每次升级 Node/Electron 都可能 ABI 不兼容
2. **数据一致性**：守护进程独占写，WAL 模式与多写入方中间态随之终结；守护进程崩溃不会留下两个不同步的 sqlite3 文件句柄
3. **架构简洁**：worker 彻底变成纯 Node 脚本，与蓝图 P5/P6 "worker 去 Electron 化"的方向完全对齐

## What Changes

- **daemon 新增 8 个写端点**（POST），覆盖 sqlite-plugin 全部 8 类 hook 落库行为：
  - `saveJobInfoFromRecommendPage` → `POST /api/records/job-info`
  - `saveChatStartupRecord` → `POST /api/records/chat-startup`
  - `saveMarkAsNotSuitRecord` → `POST /api/records/mark-not-suit`
  - `saveBossActiveStatusRecord` → `POST /api/records/boss-active`
  - `saveUserInfo` → `POST /api/records/user-info`
  - `saveJobHireStatusRecord` → `POST /api/records/job-hire-status`
  - `saveChatMessage` → `POST /api/records/chat-message`
  - `saveLlmUsage` → `POST /api/records/llm-usage`
- **sqlite-plugin 重写为纯 HTTP 客户端**：删除 `initDb()`、`DataSource`、所有 `entity/` import、所有 `migration/` import、`minimist` 解析 `--run-record-id` 的逻辑；`apply(hooks)` 里的每个 hook 改为调用对应端点；错误处理按既定降级策略（**同步阻塞重试 1 次 + 超时 3s + 失败后记录 daemon 日志**）
- **CLI 链路同步改造**：`packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs` 直接调用 daemon 端点而非走 sqlite-plugin
- **daemon 守护进程不可达时的降级策略定为：同步阻塞重试一次**（见 design D2）
- **worker 进程不再持有任何数据库连接**

**BREAKING**：sqlite-plugin 的 DataSource 初始化函数 `initDb()` 语义从"新建 DataSource 并 migrate"变为"创建纯 HTTP 客户端"，调用方（daemon 自身）不受影响但语义变了

## Capabilities

### New Capabilities
<!-- 无新增 capability——全部是对现有 data-persistence 的修改 -->

### Modified Capabilities
- `data-persistence`：TypeORM DataSource 初始化 requirement 进一步收敛——daemon 独占 DataSource，sqlite-plugin 的 hook 实现改为 HTTP 客户端，worker 进程不再打开数据库；新增"守护进程不可达时同步阻塞重试一次"的降级策略 requirement
- `daemon-service`：新增 8 个写端点作为持久化写入 API

## Impact

- `packages/daemon/src/data/` 新增写端点 controller（或在 `records.controller.ts` 里扩展 POST 路由）
- `packages/sqlite-plugin/src/` 整体重写——删除 `entity/`、`migration/` 子目录引用、`DataSource` import、`initDb()` 函数、`minimist` 解析；保留 `enums.ts` 和 `utils/parser.ts`（供 handler 数据加工）
- `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs` 同步改造
- 依赖：worker 进程不再需要 `better-sqlite3` 原生模块；sqlite-plugin 不再需要 `typeorm`、`reflect-metadata`
- 测试：`packages/sqlite-plugin/src/handlers.test.ts` 需改为 mock HTTP 响应而非 mock DataSource
