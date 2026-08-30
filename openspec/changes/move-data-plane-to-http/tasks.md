## 1. 守护进程接入数据库

- [x] 1.1 `packages/daemon` 引入 `@geekgeekrun/sqlite-plugin` 与 `typeorm`（P1 曾明令该包不得依赖原生模块，本变更是有意解除）。连接**懒加载**：只有真有人查数据才打开库，不在启动路径上多一次可能失败的 I/O
- [x] 1.2 打开后立即 `PRAGMA journal_mode = WAL`
- [x] 1.3 五个分页查询 + 按 encryptId 查历史逐条照搬旧实现（含缺省值与排序）。**取仓库改用实体名字符串而非实体类**——该包被跨 CJS/ESM 边界消费，同一个 `dist/entity/X.js` 经不同路径加载会产生两个类对象，`getRepository(类)` 于是报 “No metadata was found”
- [x] 1.4 那一处写入（创建运行记录）一并搬过来
- [x] 1.5 分页缺省值与旧实现一致（页码 1、每页 10）；非法查询参数按缺省处理，等价于旧实现的 `pageNo || 1`

## 2. 等价性比对（必须在删除旧通道之前完成）

- [x] 2.1 fixture 库：25 条开聊记录 + 25 条标记记录，日期互不相同（同值上倒序不稳定，比对会变成随机通过）
- [x] 2.2 自动化 diff：旧实现**逐字照抄**为 `legacy*` 系列，与新实现跑在同一个 DataSource 上，7 种分页组合 × 5 个查询 + 历史查询，**42 条全绿**
- [x] 2.3 另加不只是「两边一样」的具体断言：缺省即第 1 页每页 10、总条数是全表数而非本页数、开聊记录按 date 倒序、三个库**不带排序**
- [x] 2.4 逐条比对通过，可以进入删除旧通道的步骤

## 3. client-sdk 与渲染层切换

- [x] 3.1 新建 `packages/client-sdk`：封装 HTTP 请求与 WS 连接，接受注入的 `{ endpoint, token }`。**零 Node API**——有一条单测直接读自己的源码断言不出现 `node:` 前缀与 `require(`，因为它要能原封不动搬进浏览器
- [x] 3.2 **主进程**注册 `get-daemon-endpoint` IPC handler（读锁文件返回 `{ endpoint, token, pid, version }`；锁文件不存在/损坏返回 `null`）。preload 通过 `window.api.getDaemonEndpoint()` 暴露给渲染层。**不是 preload 一次性注入**——端点在守护进程重启后会变，preload 注入拿到的是旧值；每次用时让主进程现读才对。渲染层**不直接读锁文件**（design D2 硬约束，浏览器里根本没有）。落地文件：`ipc/index.ts`（加 fs + getRuntimeFolderPath import + handler）、`preload/index.ts`（加 ipcRenderer import + api.getDaemonEndpoint）、`preload/index.d.ts`（加类型声明）
- [x] 3.3 渲染层数据页逐个切到 SDK：开聊记录、标记不合适、职位库、公司库、BOSS 库、职位历史。落地方式：新增 `renderer/src/features/daemon-client.ts`（`getDaemonClient()` 每次调用都现读 `window.api.getDaemonEndpoint()`，不缓存——端点会随守护进程重启变化），5 个数据页的查询与 JobLibrary 的历史查询全部经它走 HTTP。5 个 `.test.ts` 同步改为 mock 发现服务 + `fetch`，断言升级为「URL 携带查询名与分页参数 + Bearer 令牌」；StartChatRecord 另加一条「endpoint 为 null（守护进程未启动）」用例覆盖新分支
- [x] 3.4 `run-common.ts` 的 `saveAndGetCurrentRunRecord()` 改走 HTTP。锁文件解析从 `get-daemon-endpoint` IPC handler 里提出可复用的 `src/main/features/daemon-endpoint.ts`（`readDaemonEndpoint()`），handler 与 run-common 共用；创建运行记录经 `createDaemonClient().createRunRecord()`，锁文件缺失时兜底 `run-record-id=0`（有单测）。至此旧 worker_threads 通道再无消费方，进入第 4 组删除阶段
- [ ] 3.5 E2E：数据页分页与排序表现与迁移前一致

> **当前停点**：3.3 / 3.4 已落地，渲染层与主进程的所有数据查询/写入都已走守护进程 HTTP。
> 旧的 `worker_threads` 通道（`utils/db/` + 6 个查询 handler + `get-job-history-by-encrypt-id`）
> 原样保留、再无调用方——新旧并存、可随时回滚。
> 单测：MainLayout 11 文件 85 条全绿；`run-common` + 新增 `daemon-endpoint` 单测全绿。
> 环境注记：本机 `packages/ui/node_modules` 缺失 `client-sdk`/`protocol`/`daemon` 三个 workspace
> junction（sandbox 挡了 `pnpm install`），已手动补齐并同步更新 `pnpm-lock.yaml`；
> nestjs 依赖仍装不上，涉及真实 daemon 进程的 8 个测试文件（P2 遗留）在真实终端补跑。
> 下一步：3.5 E2E，或直接进第 4 组「删除旧通道」。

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
