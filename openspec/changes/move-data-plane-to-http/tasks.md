## 1. 守护进程接入数据库

- [ ] 1.1 `packages/daemon` 引入 `@geekgeekrun/sqlite-plugin` 与 `better-sqlite3`；**同时接管双 ABI 处理**——确认 `electron-builder install-app-deps` 覆盖到这份新依赖（design D3，P1 曾明令该包不得依赖原生模块，本变更是有意解除该约束）
- [ ] 1.2 数据库文件开启 WAL；确认 `-wal` / `-shm` 文件在 E2E 运行时目录隔离与清理路径中被正确处理（design 风险项）
- [ ] 1.3 实现 8 个查询端点：开聊记录、标记不合适记录、职位库、公司库、BOSS 库、按 encryptId 查职位历史等，**逐条照搬** `db/worker/index.ts` 的 TypeORM 实现，不做任何「顺手优化」
- [ ] 1.4 实现那一处写入端点：创建并返回运行记录标识（design D4）
- [ ] 1.5 分页默认值与迁移前一致（缺省页码、缺省每页条数）

## 2. 等价性比对（必须在删除旧通道之前完成）

- [ ] 2.1 准备一份 fixture 库，内容覆盖空表、单页、多页、边界页
- [ ] 2.2 写自动化 diff 测试：同一 fixture 下分别跑 HTTP 端点与旧 `worker_threads` 通道，**逐字段**比对数据、页码、总条数
- [ ] 2.3 **重点核对** `findAndCount` 在关联查询下的计数语义、以及 `order` 在视图实体（`V*`）上的行为——这两处最容易在换实现时悄悄改变（design 风险项）
- [ ] 2.4 全部 9 项逐条比对通过，方可进入第 4 组

## 3. client-sdk 与渲染层切换

- [ ] 3.1 新建 `packages/client-sdk`：封装 HTTP 请求与 WS 连接，接受注入的 `{ endpoint, token }`
- [ ] 3.2 preload 侧注入 endpoint 与 token；**渲染层 MUST NOT 自行读锁文件**（design D2——浏览器里根本没有锁文件）
- [ ] 3.3 渲染层数据页逐个切到 SDK：开聊记录、标记不合适、职位库、公司库、BOSS 库、职位历史
- [ ] 3.4 `run-common.ts` 的 `saveAndGetCurrentRunRecord()` 改走 HTTP
- [ ] 3.5 E2E：数据页分页与排序表现与迁移前一致

## 4. 删除旧通道（前三组全绿之后单独提交）

- [ ] 4.1 删除 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/` 整个目录（含 `initDbWorker` / `createWorkerPromise` / `_uuid` 配对）
- [ ] 4.2 移除 `ipc/index.ts` 中的 6 个纯查询 handler 与 `get-job-history-by-encrypt-id`
- [ ] 4.3 确认 `?nodeWorker&url` 这一 electron-vite 专有用法在仓库中已无其它消费方
- [ ] 4.4 `grep` 复核 `_uuid` 在全仓已归零

## 5. 验收

- [ ] 5.1 `pnpm test:unit` 全绿；`pnpm test:coverage` 不跌破门槛（删除代码可能改变分母，需复核 coverage include/exclude 是否要同步调整）
- [ ] 5.2 `pnpm --filter geekgeekrun-ui build:unpack` 后跑 `pnpm test:e2e`，并在打包产物中**实际打开一次数据页**——验证守护进程的原生模块在 asar 内可用（design D3 的验收口径）
- [ ] 5.3 手工验证：同时打开数据页与运行中的任务，确认 WAL 下读不被写阻塞（界面不卡）

## 6. 收尾

- [ ] 6.1 `openspec validate move-data-plane-to-http --strict` 通过
- [ ] 6.2 确认 `data-persistence` 中记下的中间态（一写多读 + WAL）已在 P8 的 tasks 中有对应的收敛条目
- [ ] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P4 行标注对应的变更名
