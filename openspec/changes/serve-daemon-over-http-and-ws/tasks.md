## 1. 新建 `packages/daemon`（此阶段不接入守护进程，可独立验证）

- [ ] 1.1 建 `packages/daemon/package.json`：`name: "@geekgeekrun/daemon"`、`main: "dist/index.js"`、`build: "rimraf dist && tsc --outDir dist"`、`postinstall` 兜底构建（形态对齐 `@geekgeekrun/sqlite-plugin`）；依赖只含 `@nestjs/{common,core,platform-express,platform-ws,websockets}`、`ws`、`rxjs`、`reflect-metadata`、`@geekgeekrun/protocol`——**MUST NOT 依赖 `better-sqlite3` 或任何原生模块**（design D7）
- [ ] 1.2 建 `tsconfig.json`：`experimentalDecorators` + `emitDecoratorMetadata`，`rootDir: src`，并**显式 `exclude` `src/**/*.test.ts`**（`sqlite-plugin` 在这点上踩过坑，见 `CLAUDE.md`）；验证 `pnpm --filter @geekgeekrun/daemon build` 产出扁平 `dist/`
- [ ] 1.3 实现 bootstrap：Nest 应用绑定 `127.0.0.1:0`，启动后从 server 读回实际端口；验证进程启动后可从回环访问、且从本机非回环网卡地址连接失败
- [ ] 1.4 实现令牌生成（一进程一枚，进程内固定）与 `AuthGuard`：`/api/*` 与 WS 握手校验 bearer token，缺失/不匹配返回 401
- [ ] 1.5 实现来源守卫：校验 `Origin` / `Host`，不在允许集合内返回 403（允许集合的具体取值按 design Open Questions 在实现时实测填写）
- [ ] 1.6 实现 `GET /healthz`：免鉴权，只返回 `{ ok, pid, version, uptimeMs }`；验证响应体中**不含** token、任务列表与任何配置内容
- [ ] 1.7 实现锁文件读写：路径落在运行时目录下（复用 `runtime-file-utils.mjs` 的目录约定，不另起一套），内容 `{ pid, port, token, startedAt, version }`，**以 0600 创建**，进程正常退出时删除；**本阶段只写不判**，不实现抢锁/探活/接管（design D3，属 P2）
- [ ] 1.8 实现 `WS /events` 网关：握手过守卫后注册会话、断开注销，暴露当前会话数用于断言；事件名与载荷类型取自 `@geekgeekrun/protocol`，**MUST NOT 内联字符串字面量**
- [ ] 1.9 `.gitignore` 加 `packages/daemon/dist`（对齐 sqlite-plugin 的处理）

## 2. 集成测试（起真实进程，本变更的主要证据）

- [ ] 2.1 建 `packages/daemon` 的集成测试：起真实服务进程 → 读锁文件 → 用其中的 `port` + `token` 访问 `/api/*` 成功
- [ ] 2.2 鉴权用例：无 token → 401；错误 token → 401；错误 `Origin` → 403（即使 token 正确）；对应 spec 的四条可测场景
- [ ] 2.3 绑定用例：从本机非回环地址连接该端口失败；连续两次启动分配到的端口互不依赖
- [ ] 2.4 锁文件用例：字段齐全、POSIX 平台下权限为 0600、进程正常退出后文件被删除
- [ ] 2.5 `/healthz` 用例：免 token 返回 200，且响应体断言**不含** token 字段
- [ ] 2.6 WS 会话用例：握手失败不增加会话数；建立后断开会话数回落；**在有 worker 运行时建立并断开会话，worker 状态不受影响**（spec「会话不影响任务」）
- [ ] 2.7 `vitest.config.ts` 的 node project `include` 与 `coverage.include` 加入 `packages/daemon/src/**`；验证 `pnpm test:coverage` 不因新包跌破 80% 门槛

## 3. 构建链路接入（本变更真实工作量所在）

- [ ] 3.1 在 `packages/ui/scripts/steps/` 下按 sqlite-plugin 的先例增加 `@geekgeekrun/daemon` 的构建步骤，接入 `pnpm dev` / `build` / `build:unpack` 的前置流程
- [ ] 3.2 `packages/ui/package.json` 加 `"@geekgeekrun/daemon": "workspace:*"`；确认它**走 externalize**（不加进 `electron.vite.config.ts` 的 `exclude` 列表——它有 `dist/`，不适合打进 bundle）
- [ ] 3.3 验证打包产物确实带上了新包：`build:unpack` 后在产物中确认 `@geekgeekrun/daemon/dist` 存在（design 里最可能出问题的一处，`pnpm dev` 看不出来）

## 4. 接入守护进程（对现有代码的全部改动面）

- [ ] 4.1 `packages/ui/src/main/flow/LAUNCH_DAEMON.ts`：在 `import '@geekgeekrun/pm/daemon.js'` 之后 bootstrap 新服务，**整段包 try/catch，失败只记录不抛出**（spec：新服务端启动失败不得影响 JSONL 通道）
- [ ] 4.2 复核 `pm/daemon.js` **零改动**：不为新服务导出 `workers` / `userProcessClients` 等任何状态（design D2，隔离靠够不到而非靠自觉）；验证方式为 `git diff -- packages/pm/` 为空
- [ ] 4.3 复核 `DAEMON_READY` 仍只由 JSONL 端点 `listen` 成功触发（design D6），新服务的启动不参与就绪判定
- [ ] 4.4 实测 Nest bootstrap 耗时；若明显拖慢守护进程启动，改为在 `listen` 成功后再 bootstrap

## 5. 零回归验收

- [ ] 5.1 `packages/pm/daemon.test.js` **一字不改地通过**——这是旧通道未受影响的直接证据
- [ ] 5.2 `pnpm test:unit` 全绿；`git diff --stat -- '*.test.*'` 中**不应出现任何既有测试文件**（只应有新增的 daemon 测试）
- [ ] 5.3 `pnpm --filter geekgeekrun-ui build:unpack` 后跑 `pnpm test:e2e`，全部 E2E 一字不改地通过，且跑完无残留进程
- [ ] 5.4 打包产物下手工验证：应用启动后读锁文件、用其中的 port + token 访问 `/healthz` 与一个 `/api/*` 端点均成功
- [ ] 5.5 故障注入：人为让新服务 bootstrap 失败（如占位抛错），确认守护进程仍正常拉起、E2E 仍全绿——验证 spec 的「新服务端启动失败时旧通道仍可用」

## 6. 收尾

- [ ] 6.1 `openspec validate serve-daemon-over-http-and-ws --strict` 通过
- [ ] 6.2 把 design 中 Open Question（来源允许集合的实际取值）的实测结果补回 `packages/daemon` 的 README 或代码注释
- [ ] 6.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P1 行标注对应的变更名
