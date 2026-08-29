## Why

守护进程今天只有一扇门：`net` 服务器 + JSONL + `split2`，端点是 Windows 命名管道或 `os.tmpdir()` 下的 `.sock`，请求–响应靠手写的 `_callbackUuid` 配对。这扇门有三个结构性问题：

1. **只有本机同宿主的进程能敲**。UI 后续要搬进浏览器（见 `docs/geekgeekrund-refactor-blueprint.md`），浏览器连不上命名管道；MCP server、CLI 客户端同理都要各自实现一遍 JSONL 客户端。
2. **请求–响应是手搓的**。`_callbackUuid` 在守护侧与客户端各有一份配对表，UI 主进程 ↔ 渲染进程之间还有一套同构、只是换成 `MessagePort` 的 `_uuid`。两套都在重新发明 HTTP 已有的语义。
3. **没有边界**。谁连上管道谁就能发 `start-worker`，没有鉴权、没有来源校验。这在管道时代尚可接受；一旦换成网络端点，它就是必须先解决的前提。

本变更是 P1：**先把新的门装上、并且只装门**。Nest 起 HTTP + WebSocket，绑回环随机端口，发布端点与令牌，`/healthz` 可探活；**旧 JSONL 通道原样保留、一行不改**，本阶段不迁移任何调用方、不接管任何 worker 管理。

这样切的理由是它把「引入新传输层」与「改变现有行为」彻底分开：P1 之后系统的可观察行为与今天完全一致，新增部分可以被独立测试；真正有风险的生命周期改造（归属模型、进程组清理、空转退出）留给 P2，数据面搬迁留给 P4。任何一步出问题，回滚面都只有它自己。

## What Changes

- **新增包 `@geekgeekrun/daemon`（`packages/daemon`）**：NestJS 11 + `ws`，TypeScript + `tsc` 构建（对齐 `sqlite-plugin` 的形态——Nest 的装饰器与元数据要求构建步骤，这里无法像 `@geekgeekrun/protocol` 那样免编译）。
- **同一个守护进程、两扇门**：`flow/LAUNCH_DAEMON.ts` 在 `import '@geekgeekrun/pm/daemon.js'` 之后额外 bootstrap Nest 应用。两者同进程、共生共死，但**本阶段不共享状态**——新服务不读也不写 `workers` / `userProcessClients`。
- **绑定与鉴权**：监听 `127.0.0.1:0`（随机端口，避免与固定端口冲突及 Windows 上不可靠的 TIME_WAIT 判断）；所有 `/api/*` 与 WebSocket 握手 MUST 校验 bearer token，并校验 `Origin` / `Host` 以防 DNS rebinding；非回环来源一律拒绝。
- **锁文件即服务发现**：`~/.geekgeekrun/run/daemon.lock`，权限 0600，内容为 `{ pid, port, token, startedAt, version }`。**本阶段它只承担「发布」职责，不做单例仲裁**——「抢锁 / 探活 / 接管陈旧锁 / 未抢到就复用」的完整语义属于 P2，在此提前引入会改变守护进程的启动与退出行为，与本变更「零行为变更」的定位冲突。
- **端点**：`GET /healthz`（免 token，仅返回 `{ ok, pid, version, uptimeMs }` 这类最小信息，不泄漏 token 与端口以外的运行态）；`WS /events`（连接即注册为一个会话，断开即注销；本阶段只广播心跳，不广播 task 事件）。`/api/*` 的业务端点在 P2/P4 接入，本阶段只落地路由骨架与鉴权守卫。
- **协议常量落地**：会话事件名与 DTO 类型取自 P0 的 `@geekgeekrun/protocol`，成为该包 `events.mjs` / `types.d.ts` 的首个消费方。
- **不做**：不迁移任何现有调用方（`connect-to-daemon.ts`、`run-common.ts`、`pm/daemon.js` 全部不动）；不接管 worker 启停；不引入单例仲裁与空转退出（P2）；不碰数据库（P4）；不改 UI 主进程 ↔ 渲染进程的 `MessagePort` 通道（P4）；**不删除**旧 JSONL 通道（P8）。

## Capabilities

### New Capabilities

- `daemon-service`: 守护进程对外的本地服务端契约——回环绑定与随机端口、bearer token 与来源校验、锁文件形态与服务发现、`/healthz` 探活、WebSocket 会话的建立与注销，以及「新旧两扇门同进程并存」期间的隔离约束。

### Modified Capabilities

- `process-management`: 「守护进程 IPC 传输层与连接分类记账」requirement 需更新——守护进程不再只监听一个 JSONL 端点，而是同时监听既有的命名管道/Unix 套接字与新的回环 HTTP/WebSocket 端点；两条通道在本阶段各自独立记账、互不影响，JSONL 侧的行为与结构一字不变。

## Impact

- **新增**：`packages/daemon/`（`src/{main,app.module,health,events,auth,lock}.ts`、`tsconfig.json`、`package.json`，`postinstall`/`build` 走 `tsc`）；`packages/ui` 加一条 `workspace:*` 依赖。
- **改动**：`packages/ui/src/main/flow/LAUNCH_DAEMON.ts`（多一行 bootstrap）——这是本变更对现有代码的**全部**改动面。
- **依赖**：新增 `@nestjs/{common,core,platform-express,platform-ws,websockets}`、`ws`、`reflect-metadata`、`rxjs`。这些只进 `packages/daemon`，不进 `packages/ui` 的运行时依赖树。
- **构建**：`packages/daemon` 需要与 `sqlite-plugin` 同样的「先编译再用」处理——`pnpm dev` / `build:unpack` / E2E 前置步骤需加上它的构建；`@geekgeekrun/pm` 已是 externalize 的运行时依赖，新包同样走 external（它有 `dist/`，不适合打进 bundle）。
- **测试**：新增真实进程集成测试（起真实守护进程，验证锁文件字段与权限、`/healthz`、无 token 401、错误 `Origin` 403、非回环拒绝、WS 连接与断开的会话记账）；现有 `packages/pm/daemon.test.js` 与全部 E2E **应当一字不改地继续通过**——这是「旧通道未受影响」的主要证据。
- **风险**：中低。真正的风险不在 Nest 本身，而在**新包的构建与打包链路**（`dist/` 是否进得了 `app.asar`、E2E 前置步骤是否漏跑），以及守护进程从「一个 `net` 服务器」变成「还监听一个 TCP 端口」后，安全边界是否真的守住。两者都由 design.md 给出具体口径。
- **后续解锁**：P2（生命周期与进程树）、P4（数据面搬到 HTTP）、P7（MCP server）均以本变更为前置。
