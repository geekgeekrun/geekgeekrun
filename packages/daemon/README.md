# @geekgeekrun/daemon

守护进程对外的本地服务端：HTTP + WebSocket，绑回环随机端口，令牌鉴权，锁文件
发布地址。

它现在是**唯一**的底座：UI 主进程、worker、MCP 都只是它的客户端。

> 本文写于 P1（「只装门，不搬东西」，旧 JSONL 通道并行保留）。P2–P8 落地后
> 旧通道与 `@geekgeekrun/pm` 已整体删除，本文已按当前状态订正；
> 阶段脉络见 `docs/geekgeekrund-refactor-blueprint.md`。

## 就绪判定：轮询 `/healthz`

P1 时就绪信号是 fd 3 上的 `DAEMON_READY`，由旧 JSONL 端点 `listen` 成功时写出。
**P8 删除旧协议后改为轮询 `/healthz`**（见
`ui/src/main/flow/OPEN_SETTING_WINDOW/launch-daemon.ts`）——没有了旧通道，
fd 3 上也就没有东西会写那一行。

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

P1 时它只承担发布职责（写入与删除）；**抢锁、探活、接管陈旧锁、进程号复用的交叉核验
已随 P2 落地**，`startedAt` 与 `pid` 自那时起有了消费方。

它同时是**服务发现**的唯一入口：客户端从这里读端口与令牌，**不走环境变量**——
守护进程重启后端口与令牌会变，环境变量会拿到旧值。

## 依赖上那条硬约束已经作废

P1 时这里写的是「本包 **MUST NOT 依赖 `better-sqlite3` 或任何原生模块**」，
理由是不想跟着 Electron / Node 双 ABI 那套切换机制走，而在 P4 之前它也不需要碰数据库。

**P4 把数据面搬进来之后这条不再成立**：本包现在直接依赖 `better-sqlite3` 与
`typeorm`。代价如期而至——它确实要跟着双 ABI 走，这就是 `pnpm start` /
`pnpm test:*` 都要先跑 `rebuild:better-sqlite3:node` 的原因（见 `CLAUDE.md` 的 ABI 一节）。
把这条记在这里，是因为**它当初是个判断，不是个事实**；判断被后续阶段推翻了，
不该让它继续以「硬约束」的面目留在文档里。

## 构建

TypeScript + `tsc` → `dist/`，走 externalize（不打进 Electron bundle）。因此
`pnpm dev` 靠 workspace symlink 一切正常，而**打包产物只在编译过之后才可用**。
`packages/ui/scripts/steps/build-daemon.mjs` 负责这一步，已接进 `dev` / `build` /
`build:unpack` 的前置流程。

漏掉这一步的表现是「开发环境好好的、打完包起不来」，属最难查的那一类；因此验收
口径是 `build:unpack` 之后在 `app.asar` 里实际访问一次 `/healthz`，而不是只看
`pnpm dev`。
