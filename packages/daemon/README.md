# @geekgeekrun/daemon

守护进程对外的本地服务端：HTTP + WebSocket，绑回环随机端口，令牌鉴权，锁文件
发布地址。

**本阶段（P1）只装门，不搬东西。** 旧的 JSONL 通道（`@geekgeekrun/pm`）原样保留、
一行未改；本包不接管任何 worker 管理，也不读写旧通道的状态。

## 两扇门的隔离靠「够不到」

`pm/daemon.js` 的 `workers` / `userProcessClients` 等状态都是模块内局部变量、
没有导出。本包**刻意不为它们添加导出**——隔离由模块边界保证，不依赖实现者的自觉。

把这些状态提出来、成为两扇门共同的依赖，是 P2 的第一步，不是 P1 的。

## 就绪判定没有变

fd 3 上的 `DAEMON_READY` 仍由旧 JSONL 端点 `listen` 成功时写出，本包的启动
**不参与**就绪判定。现有拉起方与 `packages/pm/daemon.test.js` 都在依赖那个时序；
本变更的定位是零行为变更，就绪判定是最不该动的一处。

因此 `bootstrapDaemonService()` 的失败也不得影响旧通道——`LAUNCH_DAEMON.ts` 里
整段包 try/catch，失败只记录。

## 边界

四条，全部有自动化测试（`src/authorize.test.ts` 与 `src/service.test.ts`）：

| 门槛 | 规则 | 违反时 |
|---|---|---|
| 绑定 | 只监听 `127.0.0.1`，端口由系统分配 | 外部地址根本连不上 |
| 令牌 | `Authorization: Bearer <token>`，恒定时间比较 | 401 |
| 来源 | `Origin` 白名单 | 403（**即使令牌正确**） |
| Host | 必须是回环 | 403 |

`Host` 校验是 DNS rebinding 的正面防线：攻击者把自己的域名解析到 `127.0.0.1`，
浏览器发出的请求 `Host` 是那个域名而非 `127.0.0.1`，据此即可拒绝。令牌挡得住
直接读取，挡不住这一手。

### Origin 白名单的实际取值

design 里这一条是 Open Question，实测后定为：

- **无 `Origin` 头** → 放行。非浏览器客户端（Node、CLI、将来的 MCP）不发这个头。
- **`file://` 与字面量 `null`** → 放行。Electron 渲染层加载 `file://` 页面时的来源。
- **回环 http(s)**（`localhost` / `127.0.0.1` / `::1`，任意端口）→ 放行。开发态
  Vite（`http://localhost:5173`）以及将来跑在浏览器里的 UI。
- 其余一律 403。

端口不做限制：开发态 Vite 端口会变，钉死它只会带来无谓的维护，而端口本身不构成
任何安全边界（同一台机器上的页面都能选任意端口）。

## HTTP 与 WebSocket 共用同一份准入判定

`auth/authorize.ts` 的 `authorizeRequest()` 同时被 Nest 全局守卫和 `ws` 的
`verifyClient` 调用。**共用是有意的**：两扇门若各写一遍，迟早不一致，而不一致的
那一侧就是缺口。

事件通道没有走 Nest 的 WS 网关，而是把 `ws` 直接挂在 Nest 的底层 HTTP server 上
——spec 要求「握手鉴权失败不建立会话」，需要在 upgrade 阶段就拒绝，`verifyClient`
是最直接的位置；经网关只能在连接建立后再断开，语义不同。

## 锁文件

`<运行时目录>/run/daemon.lock`，**0600**，内容 `{ pid, port, token, startedAt, version }`。

它承载令牌，是**凭据文件**而非配置文件。`version` 写的是**应用版本**而不是本包
版本——它要能回答「现在跑着的是哪一个构建」。

本阶段它**只承担发布职责**：写入与删除。抢锁、探活、接管陈旧锁、进程号复用的
交叉核验属于 P2——提前引入会改变守护进程的启动与退出行为，与本阶段的定位冲突。

`startedAt` 与 `pid` 此刻还没有消费方，先写进去是给 P2 的交叉核验备料。

## 依赖上的一条硬约束

本包 **MUST NOT 依赖 `better-sqlite3` 或任何原生模块**。一旦引入，它就要跟着
Electron / Node 双 ABI 那套切换机制走（见 `CLAUDE.md`），而在 P4 之前它根本
不需要碰数据库。

## 构建

TypeScript + `tsc` → `dist/`，走 externalize（不打进 Electron bundle）。因此
`pnpm dev` 靠 workspace symlink 一切正常，而**打包产物只在编译过之后才可用**。
`packages/ui/scripts/steps/build-daemon.mjs` 负责这一步，已接进 `dev` / `build` /
`build:unpack` 的前置流程。

漏掉这一步的表现是「开发环境好好的、打完包起不来」，属最难查的那一类；因此验收
口径是 `build:unpack` 之后在 `app.asar` 里实际访问一次 `/healthz`，而不是只看
`pnpm dev`。
