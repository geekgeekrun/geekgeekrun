## 1. 守护进程：新增 8 个写入端点 + 数据比对 service

依赖：P4（daemon 已有 `/api/records/` 读取端点骨架）+ P8（daemon 独享数据库）

- [ ] 1.1 在 `packages/daemon/src/data/` 下新建 `persistence-write.service.ts`：把 `packages/sqlite-plugin/src/handlers.ts` 里 8 个写入函数 + 3 个 ChangeLog 比对函数（`getBossInfoIfIsEqual`、`getCompanyInfoIfIsEqual`、`getJobInfoIfIsEqual`）**完整复制**过来，参数签名保持不变，返回值语义不变。验证：复制后这些函数能通过 TypeScript 编译（`pnpm tsc` in daemon 包）
- [ ] 1.2 新建 `packages/daemon/src/data/records-write.controller.ts`，8 个 POST 路由：
  - `POST /api/records/job-info`
  - `POST /api/records/chat-startup`
  - `POST /api/records/mark-not-suit`
  - `POST /api/records/boss-active`
  - `POST /api/records/user-info`
  - `POST /api/records/job-hire-status`
  - `POST /api/records/chat-message`
  - `POST /api/records/llm-usage`
  
  每个 endpoint 接收 `{ workerId, taskId?, data }` JSON，调用 1.1 的 service 函数执行写入，返回 `{ ok: true, ... }`。workerId 归属校验：检查 workerId 是否在 daemon 的 `state.workers` Map 里。验证：`pnpm vitest run packages/daemon/src/data/` 下 controller 测试全绿
- [ ] 1.3 新建 `packages/daemon/src/data/persistence-write.service.test.ts`：把 sqlite-plugin 的 `handlers.test.ts` 迁过来，输入 fixture 不变，输出断言不变（语义必须 100% 等价）。验证：测试全绿
- [ ] 1.4 在 daemon AppModule 注册新 controller 和 service。验证：`pnpm tsc` 通过 + daemon 能启动

## 2. sqlite-plugin 重写为 HTTP 客户端

依赖：第 1 组（daemon 端点就绪后 sqlite-plugin 才能调用）

- [ ] 2.1 新建 `packages/sqlite-plugin/src/daemon-client.ts`：实现 `fetchWorker()` 辅助函数——从环境变量 `GEEKGEEKRUND_DAEMON_PORT` / `GEEKGEEKRUND_DAEMON_TOKEN` 读 port/token，提供 `write(path, data)` 方法，内含 3s 超时 + 一次重试逻辑（设计 D1）。失败时打印 `[sqlite-plugin] write failed` 并返回 `null`，**不抛异常**。验证：单测覆盖超时、重试、成功、token 缺失 4 种场景
- [ ] 2.2 重写 `packages/sqlite-plugin/src/index.ts`：删除所有 `entity/` import、`migration/` import、`import "reflect-metadata"`、`minimist` 解析、`initDb()` 函数。`SqlitePlugin.apply(hooks)` 里每个 hook 改为：
  - hooks.pageGotten → daemonClient.write('/api/records/job-info', { ... })
  - hooks.userInfoResponse → daemonClient.write('/api/records/user-info', { ... })
  - hooks.jobDetailIsGetFromRecommendList 两次 tap → 分别 write job-info 和 job-hire-status
  - hooks.newChatStartup → daemonClient.write('/api/records/chat-startup', { ... })
  - hooks.jobMarkedAsNotSuit → daemonClient.write('/api/records/mark-not-suit', { ... })
  - hooks.mainFlowWillLaunch → 保留查询（回灌到内存屏蔽集合，daemon read endpoint 可满足）
  
  保留 `enums.ts` 和 `utils/parser.ts`（hook 数据加工仍需 parseSalary/parseCompanyScale）。验证：`pnpm tsc` 通过 + 不再出现任何 typeorm/better-sqlite3 import
- [ ] 2.3 更新 `packages/sqlite-plugin/package.json`：删除 dependencies 里的 `typeorm`、`better-sqlite3`、`reflect-metadata`、`minimist`；新增对 `@geekgeekrun/protocol` 的 workspace 依赖（workerId 类型可能需要）。验证：`pnpm install` 通过 + 插件包体积显著减小

## 3. CLI 链路同步

依赖：第 2 组

- [ ] 3.1 `packages/run-core-of-geek-auto-start-chat-with-boss/daemon-main.mjs` 移除 sqlite-plugin 直接调用（如果它有的话），改为调 daemon 端点。先 grep 确认有没有直接引用 sqlite-plugin DataSource 写入。验证：grep 无直连写入
- [ ] 3.2 确保 `GEEKGEEKRUND_DAEMON_PORT` / `GEEKGEEKRUND_DAEMON_TOKEN` 在 worker 启动时正确注入。修改 daemon worker spawn 代码，加上这两个环境变量（port 来自 daemon 自身 `_port`，token 来自 daemon 自身 `_token`）。验证：worker 进程 `process.env` 能看到这两个值

## 4. 验收

- [ ] 4.1 `pnpm vitest run` 全量过，新增 daemon 写入端点测试（至少覆盖 3 个 endpoint 的 happy path + 1 个 workerId 校验失败）
- [ ] 4.2 `pnpm build` 所有包通过
- [ ] 4.3 `rg -l "typeorm|better-sqlite3|reflect-metadata" packages/sqlite-plugin/src` 零输出
- [ ] 4.4 真实跑一轮自动开聊：启动 daemon → spawn worker → 触发 puppeteer hook → 断言守护进程数据库正确写入（比对改造前的落库条数与字段值）
- [ ] 4.5 制造守护进程不可达场景（daemon 启动后手动 kill），启动 worker → 断言 worker 不崩溃、hook 日志可见、落库不阻塞主流程
- [ ] 4.6 `openspec validate sqlite-plugin-via-daemon-endpoints --strict` 通过

## 5. 收尾

- [ ] 5.1 更新 `docs/geekgeekrund-refactor-blueprint.md`：P8 的"worker 写库收敛到 HTTP"标注本次 change 名；检查蓝图中 `sqlite-plugin` 相关描述是否过时
- [ ] 5.2 回答 design Open Questions：守护进程侧日志是否需要加、workerId 校验精度确认
- [ ] 5.3 确认没有遗漏的 CLI 链路（`migrate-read-no-reply-reminder` 等在途 change 不影响，它们的 sqlite-plugin 接入也会在本 change 完成后自然过渡）
