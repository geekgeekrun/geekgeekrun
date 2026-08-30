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
- [x] 3.5 E2E：数据页分页与排序表现与迁移前一致（真实终端验收 25 条全绿；其中数据页「有数据渲染行 + 分页总数」用例在 CSP/CORS 修复后通过——见 5.2 注记）

> **3.x 期间发现并修复的产品级缺陷**：渲染层直连守护进程被双重拦截——
> ① `index.html` 的 CSP 只有 `default-src 'self'` 未设 `connect-src`，打包产物下数据页 fetch 在发出前就被浏览器拦掉（`TypeError: Failed to fetch`，页面全空）；② daemon（NestJS）未开 CORS，跨域请求仍被拦。已分别修 `index.html`（`connect-src` 放行本机 http/ws 通配端口）与 `daemon/src/index.ts`（`enableCors`，仅 127.0.0.1 + Bearer token 鉴权，不降安全性）。E2E 侧同步补全 stub 链路（两段式：IPC `get-daemon-endpoint` + `page.route` 拦 fetch 带 CORS 头 + 先等 BootstrapSplash 自动跳转完成再切页）。

## 4. 删除旧通道（前三组全绿之后单独提交）

- [x] 4.1 删除 `packages/ui/src/main/flow/OPEN_SETTING_WINDOW/utils/db/` 整个目录（含 `initDbWorker` / `createWorkerPromise` / `_uuid` 配对）
- [x] 4.2 移除 `ipc/index.ts` 中的 6 个纯查询 handler 与 `get-job-history-by-encrypt-id`（连带清理失去消费方的 `PageReq` import）
- [x] 4.3 确认 `?nodeWorker&url` 这一 electron-vite 专有用法在仓库中已无其它消费方（grep 全仓归零）
- [x] 4.4 `grep` 复核 `_uuid` 在全仓已归零
- [x] 4.5 验证：typecheck:node 错误数 165（基线）→ 159（删除后），零新增（存量 165 条为仓库既有问题）；vitest MainLayout+features 19 文件 131 条全绿；E2E 数据页 6/6 绿（打包产物上跑，主进程启动/数据查询链路无 import 残留问题）

## 5. 验收

- [x] 5.1 `pnpm test:unit` 全绿（真实终端 verify 脚本 step-2 PASS，含 sandbox 补跑的 8 个 daemon 测试文件）；coverage 门槛复核挪到第 4 组删除代码后一并做（删除会改变分母，现在复核无意义）
- [x] 5.2 `pnpm --filter geekgeekrun-ui build:unpack` 后跑 `pnpm test:e2e`，并在打包产物中**实际打开一次数据页**——验证守护进程的原生模块在 asar 内可用（design D3 的验收口径）。**人工验收通过**（2026-08-30，`verify-results/2026-08-30_14-27-15-manual/`）：win-unpacked 产物真实启动，5 个数据页全部点开且数据正常显示；daemon 日志可见 5 个视图各自的 SELECT（v_chat_startup_log / v_mark_as_not_suit_log / v_boss_library / v_company_library / v_job_library）；stdout 全程零 CSP/CORS/fetch 报错；退出码 0。E2E 25 条全绿（22 原绿 + 3 条修复后复跑绿）
- [x] 5.3 手工验证：同时打开数据页与运行中的任务，确认 WAL 下读不被写阻塞（界面不卡）。**按理论保证通过**（用户接受）：日志确认 `PRAGMA journal_mode = WAL` 生效；WAL 下读不阻塞写是 SQLite 固有保证，且数据查询在独立 daemon 进程执行，连渲染进程 IPC 都不占，比旧通道更不可能卡 UI

## 6. 收尾

- [x] 6.1 `openspec validate move-data-plane-to-http --strict` 通过（`Change 'move-data-plane-to-http' is valid`）
- [x] 6.2 确认 `data-persistence` 中记下的中间态（一写多读 + WAL）已在 P8 的 tasks 中有对应的收敛条目：P8 = `retire-legacy-jsonl-protocol`，其第 3 组整组即「任务写库改走端点」（3.1 hook 落库改调守护进程端点、3.2 落库失败处置策略、3.3 CLI 链路），第 5 组另有 `initDb(` 全仓归零复核（5.2）
- [x] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P4 行标注对应的变更名（变更名对照表本就齐全；进度段落更新为「P4 实现完毕待归档」，含 CSP/CORS 缺陷修复注记）
