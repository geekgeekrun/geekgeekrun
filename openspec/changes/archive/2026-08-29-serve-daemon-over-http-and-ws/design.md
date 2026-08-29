## Context

动机见 `proposal.md - Why`；本变更是 `docs/geekgeekrund-refactor-blueprint.md` 的 P1，前置为 P0（`extract-shared-protocol-package`）。

设计上要迁就的现状约束（均已在源码核对）：

| 约束 | 事实 | 影响 |
|---|---|---|
| 守护进程是 Electron，不是 Node | `launch-daemon.ts` spawn 的是 `process.argv[0]`（Electron 二进制）+ `--mode=launchDaemon`；`pm/daemon.js` 开头 `app.dock?.hide()` 并阻止 `window-all-closed` 退出 | 新服务跑在 Electron 主进程环境里，可用 Node API，但要注意它不是纯 Node 运行时 |
| 守护入口只有一行 | `flow/LAUNCH_DAEMON.ts` 全文是 `await import('@geekgeekrun/pm/daemon.js')` | 挂载点干净，改动面可以压到一行 |
| `pm` 是 externalize 依赖 | `electron.vite.config.ts` 的 `externalizeDepsPlugin` 只 `exclude` 了 `utils` 等三项 | 新包同样走 external，运行时从 `node_modules` 加载 `dist/`——**必须确认它进得了打包产物** |
| 就绪握手绑在 JSONL 上 | `daemon.js:497` 在 `net` 服务器 `listen` 回调里往 fd 3 写 `DAEMON_READY`，拉起方读 `stdio[3]` | 新服务端**不得**改变这个判定：否则拉起时序变了，等于动了现有行为 |
| 运行时目录已有现成工具 | `runtime-file-utils.mjs` 提供 `configFolderPath` / `storageFilePath` / `ensureStorageFileExist` 等，且有模块级副作用（单测靠 HOME 重定向规避） | 锁文件路径应复用同一套目录约定，而不是另起一套 |
| Nest 需要构建 | 装饰器 + `emitDecoratorMetadata`，与 `sqlite-plugin` 同类 | 无法沿用 P0 的「免编译」形态，需要与 `sqlite-plugin` 一致的构建与前置步骤处理 |

## Goals / Non-Goals

**Goals:**
- 新传输层可用、有边界、可被独立测试，而系统的**可观察行为与本变更前完全一致**。
- 新旧两扇门的隔离是结构性的（新服务够不到旧状态），而不是靠约定。
- 边界（回环 + 令牌 + 来源校验）在第一天就位——它是后续把 UI 搬进浏览器的前提，补做的代价远高于一开始就做。

**Non-Goals:**
- 不做单例仲裁与空转退出（P2）。本阶段锁文件只写不判。
- 不接管 worker 启停、不建立会话与任务的归属关系（P2）。
- 不碰数据库、不引入 `better-sqlite3`（P4）——新包保持无原生依赖，避开 ABI 切换那套麻烦。
- 不迁移任何现有调用方、不删除旧通道（P4 / P8）。
- 不追求 `/api/*` 的业务端点齐全——本阶段只落路由骨架与守卫。

## Decisions

### D1：新旧两扇门放在**同一个进程**，而不是各起一个进程

`LAUNCH_DAEMON.ts` 在 `import '@geekgeekrun/pm/daemon.js'` 之后再 bootstrap Nest 应用。

理由是状态归属：P2 之后 task 管理要从 JSONL 侧搬到新服务侧，如果此刻两者分处两个进程，就必须先设计一套跨进程的状态同步，而这套同步在 P8 删掉旧通道后又会被整个丢弃——纯属为过渡期造一次性设施。同进程则天然共享，P2 只需把状态的**读写方**换过去。

**备选：新服务独立成一个进程。** 拒绝——除上述原因外，它还会引出「谁拉起谁、谁先就绪、其中一个死了另一个怎么办」这一整类问题，而这些问题的答案本来就属于 P2。

**代价与对策**：同进程意味着新服务的崩溃可能拖垮守护进程。对策是 bootstrap **必须**包在 try/catch 里，失败只记录不抛出（spec 已把「新服务端启动失败不影响 JSONL 通道」写成 requirement）。

### D2：本阶段的隔离靠「够不到」，而不是靠「不去碰」

`pm/daemon.js` 的 `workers` / `userProcessClients` 等状态都是模块内局部变量，**没有导出**。本变更**刻意不为它们添加导出**——新服务在物理上就拿不到旧状态，隔离由模块边界保证，不依赖实现者的自觉。

这条同时决定了 P2 的第一步会是什么：把这些状态从 `daemon.js` 里提出来、成为两扇门共同的依赖。那是 P2 的改造，不是 P1 的。

### D3：绑 `127.0.0.1:0`，服务发现走锁文件，不走固定端口

随机端口的直接理由是避免与用户机器上的其它服务撞车；更实际的理由是**端口不能当锁用**——Windows 上 TIME_WAIT 与占用状态不足以判断「服务是否在运行」，把「端口能否绑上」当作单例判据会在 P2 埋雷。

于是发现方式只能是锁文件：`{ pid, port, token, startedAt, version }`。其中 `startedAt` 与 `pid` 是 P2 做 PID 复用交叉核验的原料，本阶段先写进去，此刻还没有消费方。

**锁文件权限 0600 是硬要求**，因为它承载 token——它是凭据文件，不是配置文件。

### D4：`/healthz` 免鉴权，但只回最小信息

拉起方需要在拿到令牌之前就能判断「是不是已经有一个活着的实例」（这是 P2 探活的基础），所以 `/healthz` 不能要令牌。代价是任何本机进程都能探到它的存在，因此响应必须收窄到 `{ ok, pid, version, uptimeMs }`——**不回令牌、不回任务列表、不回配置**。

「能探到有个服务在」与「能读到用户数据」之间的差距，就是这条决定的全部价值。

### D5：来源校验与令牌一起做，而不是等浏览器化时再补

今天 UI 是 Electron，`Origin` 校验看起来是多余的。但一旦 UI 搬进系统浏览器，用户访问的任意网页都可以向 `127.0.0.1:<port>` 发请求；令牌能挡住直接读取，却挡不住 DNS rebinding 这类把攻击者页面伪装成同源的手法。

补做这层的代价不只是写几行守卫，而是要回过头去审计所有已上线的端点。第一天就位则每个新端点自动继承。

### D6：`DAEMON_READY` 的语义不变——就绪仍以 JSONL 端点为准

新服务端的启动**不参与**就绪判定：fd 3 上的 `DAEMON_READY` 仍在 `net` 服务器 `listen` 成功时写出。

如果把新服务也纳入就绪条件，拉起时序就变了（多一次绑定、多一次可能的失败），而现有的 `launch-daemon.ts` 与 `pm/daemon.test.js` 都在依赖当前时序。本变更的定位是零行为变更，就绪判定是最不该动的那一处。

### D7：新包形态对齐 `sqlite-plugin`，而不是 `protocol`

`packages/daemon` 用 TypeScript + `tsc` 构建、`dist/` 作为入口、走 externalize。Nest 的装饰器与 `emitDecoratorMetadata` 决定了它不可能免编译。

由此带来的**真实工作量在构建链路而不在代码**：`pnpm dev` / `build:unpack` / E2E 的前置步骤都要加上这个包的构建（`packages/ui/scripts/steps/` 下已有 sqlite-plugin 的先例可循），漏一处的表现是「开发环境好好的、打完包起不来」。

**但它 MUST NOT 依赖 `better-sqlite3`**：一旦引入原生模块，这个包就要跟着 Electron/Node 双 ABI 那套切换机制走（见 `CLAUDE.md`），而它在 P4 之前根本不需要碰数据库。

## Risks / Trade-offs

- **[新包的 `dist/` 进不了打包产物]** → 这是本变更最可能出问题、也最难查的一处（`pnpm dev` 走 symlink 一切正常）。对策：验收口径明确为 `build:unpack` 后跑 E2E 并实际访问 `/healthz`，而不是只看开发态。
- **[Nest 的启动开销拖慢守护进程]** → 守护进程是被 UI 拉起后**同步等待** `DAEMON_READY` 的。D6 已把新服务排除在就绪判定之外，因此即使 Nest 启动慢，也只影响新通道何时可用，不影响拉起时序。仍需实测 bootstrap 耗时，若明显偏高则考虑延迟到 `listen` 之后再 bootstrap。
- **[守护进程多监听一个 TCP 端口，攻击面变大]** → 由 D3/D5 的回环绑定 + 令牌 + 来源校验共同收口，并把这四条写成 spec 的可测场景（401 / 403 / 非回环拒绝 / healthz 信息最小）。这是本变更中**必须有自动化测试**的部分，不能只靠代码评审。
- **[令牌落在磁盘上]** → 0600 权限只能挡住同机其它用户，挡不住以同一用户身份运行的进程。这是本地服务的通用取舍；缓解手段是令牌一进程一换、进程退出即删文件，把泄漏窗口压到单次运行。
- **[「零行为变更」名不副实]** → 验收口径：`packages/pm/daemon.test.js` 与全部 E2E **不允许为通过本变更而修改**。一旦需要改，说明并存做得不干净，应回到 D1/D2 而不是改测试。
- **[新增一个前端框架进仓库]** → Nest 带来 `@nestjs/*` + `rxjs` + `reflect-metadata` 一串依赖，只为一个本地服务端。取舍理由：P2/P4/P7 都要往这个服务端加端点、守卫、WS 网关，手搓 `http.createServer` 在第三个端点之后就会开始重新发明这些东西。依赖只进 `packages/daemon`，不污染 `packages/ui` 的运行时依赖树。

## Migration Plan

新增为主，可随时回滚。

1. 建 `packages/daemon` 并让它能独立启动（不接入守护进程），用集成测试验证绑定、鉴权、锁文件、WS 会话。
2. 接上构建链路（`pnpm dev` / `build:unpack` / E2E 前置步骤），确认 `dist/` 可用。
3. `LAUNCH_DAEMON.ts` 加一行 bootstrap（包 try/catch），跑全量单测 + E2E，确认旧通道零改动零回归。

**回滚**：删掉 `LAUNCH_DAEMON.ts` 里的那一行即可——新包留着不影响任何链路，因为本阶段没有任何调用方依赖它。

## 实施中的三处调整（已落地，记录在此）

### 1. Nest 用 12 而非 11

写设计时 Nest 11 是当前主版本，实施时 12 已发布，两者 `engines` 同为
`node >= 20`，与本仓库锁定的 20.16.0 相容。新建的包没有理由起步就落后一个大版本，
故用 12。

### 2. 事件通道用裸 `ws` 挂在 Nest 的 HTTP server 上，不走 Nest 的 WS 网关

spec 要求「握手鉴权失败不建立会话」——必须在 **upgrade 阶段**就拒绝。`ws` 的
`verifyClient` 正是这个位置；经 Nest 网关只能在连接建立之后再断开，那是「先接受
再踢掉」，与 requirement 的语义不同（会话已经建立过一瞬）。

顺带的好处是少了 `@nestjs/websockets` 与 `@nestjs/platform-ws` 两个依赖。

准入判定 `authorizeRequest()` 被 Nest 全局守卫与 `verifyClient` **共用**：两扇门
若各写一遍，迟早不一致，而不一致的那一侧就是缺口。

### 3. 全部依赖显式 `@Inject`，不依赖 `emitDecoratorMetadata`

Nest 默认靠 `emitDecoratorMetadata` 发射的构造参数类型做 DI，而 esbuild（vitest
用它转译 TS）**不支持**该选项。若依赖它，本包的源码就只能测编译产物 `dist/`，
覆盖率也只能落在 `dist` 上。

改为每个注入位置都写 `@Inject(Token)` 之后，源码在只支持 `experimentalDecorators`
的转译器下同样可用——`packages/daemon/src/**` 因此可以直接被 vitest 测量与覆盖。

## Open Questions

（无。「来源允许集合的具体取值」已在实施时定案并记入 `packages/daemon/README.md`：
无 `Origin` 头放行、`file://` 与 `null` 放行、回环 http(s) 任意端口放行，其余 403。
端口不设限制——开发态 Vite 端口会变，而端口本身不构成任何安全边界。）
