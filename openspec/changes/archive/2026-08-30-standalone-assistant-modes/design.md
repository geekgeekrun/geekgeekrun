## Context

动机见 `proposal.md - Why`；本变更是 `docs/geekgeekrund-refactor-blueprint.md` 的 P5，前置为 P1（HTTP）、P2（argv 转发与归属模型）。

现状核对（均已在源码确认）：

| 事实 | 位置 | 影响 |
|---|---|---|
| worker 里 `dialog.showMessageBox` 共 7 处 | 开聊 2、已读不回 4、站点注入 1 | `messageBox` 模式必须覆盖这 7 处的全部选项组合 |
| worker 里**就地建窗** 5 处 | `configWithBrowserAssistant` ×3、`loginWithCookieAssistant` ×2 | 这才是 worker 必须是 Electron 的真正原因，比 `dialog` 更根本 |
| `initIpc()` 611 行、40 个 handler | `OPEN_SETTING_WINDOW/ipc/index.ts` | 拆分面很大；其中仅约 15 个与助手相关 |
| `cookieAssistantWindow.ts` 已有 `modal: !!parent` | 该文件 | 「parent 可选」不是新发明，已有先例可对齐 |
| `common-job-condition.ts` 是 `parent: mainWindow!, modal: true` | 该文件 | 这类硬依赖是本变更要逐个解开的 |
| 9 个窗口工厂集中在 `window/` | `window/*.ts` | 页面路由已是 `#/xxx` hash，独立模式无需新增构建产物 |

## Goals / Non-Goals

**Goals:**
- worker 静态依赖里不再出现 Electron——这是可自动断言的、也是 P6 的准入条件。
- 助手有且只有一套实现，同时服务用户手动启动、worker 请求、外部客户端唤起。
- 界面请求的双向孤儿都有确定处置，不出现「窗口没人认领」或「worker 永远等下去」。

**Non-Goals:**
- 不改任何助手的界面与业务逻辑（保存什么、校验什么一字不变）。
- 不收编 `DOWNLOAD_DEPENDENCIES`（它已是独立进程，只是走 fd 3 而非统一出口，留到 P8）。
- 不引入新的 Runner 运行时（P6）——本变更只是拆掉它的障碍。
- 不重做窗口的视觉与交互。

## Decisions

### D1：由守护进程代为 spawn，而不是 worker 自己 spawn

worker 自己 `spawn` 一个 Electron 进程在技术上更简单——少一次网络往返。但那样开出来的窗口**不在任何人的账上**：worker 被强杀（P2 的进程组清理正是会这么做）时，窗口就成了孤儿，用户会看到一个跟谁都没关系的对话框飘在桌面上。

交给守护进程之后，界面进程与其它 task 一样有 owner（就是发起请求的那个 task），P2 的归属与清理规则自动适用，不需要为它单独写一套清理。

代价是 worker 需要发一次会挂起的 HTTP 请求。这是可接受的：它本来就是要阻塞等用户操作的。

### D2：界面请求用「挂起的 HTTP 请求」，而不是「发消息 + 等事件」

语义上这就是一次同步调用：worker 问一句、等答案。用挂起的请求表达最直白——超时、取消、错误都由 HTTP 层面处理，worker 侧就是一个 `await`。

**备选：发一条 WS 消息，再监听结果事件。** 拒绝——那需要 worker 自己维护「请求 id → 等待中的 Promise」的配对表，也就是把 P4 刚删掉的 `_uuid` 模式再手写一遍。

需要注意的是挂起时长可能很久（用户可能盯着登录窗口发呆几分钟），因此这条请求**不能套用默认的 HTTP 超时**，必须显式配置为长超时或无超时，靠双向孤儿处置来收敛。

### D3：`messageBox` 是一个模式，不是一个特例

把 `dialog.showMessageBox` 的替身做成第六个 `--mode`，而不是在守护进程里内置一个「弹窗能力」，理由有三：

- 它与其它五个助手走完全相同的派生、归属、结果回传路径，不需要第二套机制；
- 它天然可被外部客户端（MCP）调用——「让用户确认一下」是个通用能力；
- 它可以被独立测试与独立启动，不必先造出一个 worker 才能验证。

选项经**临时文件**传入而非命令行参数：`detail` 可能很长、可能含换行与引号，命令行转义在两个平台上行为不同，是一类经典的踩坑点。

### D4：`registerXxxIpc()` 必须幂等

独立模式下同一进程可能多次开关同一个助手窗口。Electron 的 `ipcMain.handle` 对同一 channel 重复注册会直接抛「Attempted to register a second handler」。

因此每个助手的注册函数 MUST 先 `removeHandler` 再 `handle`，并在窗口 `closed` 时注销。现有代码里 LLM 模拟测试窗已经这么做了（`closed` 时 `removeHandler`），本变更把它变成所有助手的统一约定。

### D5：worker 去 Electron 化要靠**静态断言**守住，不能靠代码评审

「worker 里不许出现 `from 'electron'`」是本变更的核心成果，也是 P6 的准入条件。但它极易在后续维护中被无意破坏——加一行 `import { dialog }` 就能解决的问题，没人会觉得是大事。

因此必须有一条自动化断言：扫描三个 worker 入口及其**传递依赖**，出现 Electron 引用即失败。注意是传递依赖——只查入口文件会被一层 `import` 绕过去。

### D6：拆 `initIpc()` 只拆助手相关的部分

611 行里约 15 个 handler 与助手相关，其余是配置读写、任务启停、数据查询（P4 已移走一部分）。本变更**只拆助手那部分**，其余原样留在 `initIpc()`。

一次性重构全部 40 个 handler 会让本变更的 diff 大到无法评审，且与 P4/P8 的改动面重叠。拆分的边界按「这个 handler 是否属于某个可独立启动的模式」来划，不按「代码看起来该不该在一起」。

## Risks / Trade-offs

- **[`messageBox` 覆盖不全]** → 7 处调用的选项组合（type / message / detail / buttons / 是否需要回值）必须逐处核对。缓解：改造前先把 7 处的实际参数列成表，逐条对照实现，而不是先写一个通用弹窗再去适配。
- **[拆 `initIpc()` 引入注册时机 bug]** → handler 的注册时机与窗口生命周期耦合（有些是「打开窗口时现场注册」）。缓解：D4 的幂等约定 + 每个助手一条「重复开关不报错」的测试。
- **[挂起请求的超时策略搞错]** → 太短会在用户还在操作时把请求掐掉，太长（或无限）会在异常时堆积。缓解：不设固定超时，改由双向孤儿处置收敛——界面进程结束或请求方消失，两者任一发生即结束请求。
- **[worker 去 Electron 化不彻底]** → 由 D5 的静态断言守住。若断言发现某处确实需要 Electron 能力（本次核对认为没有），必须先回到设计而不是加例外。
- **[独立模式下的窗口没有主窗口做锚点]** → 位置、层级、任务栏图标在三个平台上表现不同。缓解：独立模式显式设置窗口位置与 `show` 时机，不依赖父窗口的默认行为。
- **[与 P2 的 desktop-app requirement 撞车]** → P2 修改「主进程窗口体系与桌面模式分发」，本变更修改「首次启动协议门槛与模态窗口惯用法」——**刻意选了不同的 requirement 以避免冲突**。但两者都动 `main/index.ts` 的 mode 分发，代码层面仍需按顺序落地。

## Migration Plan

1. **先造 `messageBox` 模式**并让它可独立启动、可被守护进程派生——它是最小的、可独立验证的一块。
2. **接上界面请求端点**，用 `messageBox` 打通端到端（含双向孤儿处置）。
3. **逐个替换 worker 的 7 处 `dialog`**，每替换一处就跑一次静态断言看 Electron 依赖是否减少。
4. **拆助手 IPC 并让五个助手支持独立模式**。
5. **替换 worker 的 5 处就地建窗**，最后摘除 `app` / `whenReady` / `initPublicIpc` 样板。
6. 静态断言归零、E2E 全绿。

**回滚**：按步回滚。第 3 步之前 worker 完全没动；第 5 步是不可逆点（摘除样板后 worker 不再是 Electron 应用），应单独提交。
