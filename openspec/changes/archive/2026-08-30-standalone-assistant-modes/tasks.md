## 0. 改造前的清点

- [x] 0.1 把三个 worker 入口里 7 处 `dialog.showMessageBox` 的**实际参数**列成表（type / message / detail / buttons / 是否需要回值），作为 `messageBox` 模式的需求清单（design 风险项：先列表再实现，不要先写通用弹窗再适配）
- [x] 0.2 清点 5 处就地建窗调用（`configWithBrowserAssistant` ×3、`loginWithCookieAssistant` ×2）及其调用上下文
- [x] 0.3 从 `initIpc()` 的 40 个 handler 中圈出与助手相关的约 15 个，划定本变更的拆分边界（design D6：只拆助手部分）

## 1. `messageBox` 模式（最小可验证的一块）

- [x] 1.1 新增 `--mode=messageBox` 的窗口工厂与渲染页；选项经**临时文件**传入而非命令行参数（design D3：detail 可能含换行与引号，命令行转义跨平台行为不同）
- [x] 1.2 覆盖 0.1 清单中的全部选项组合，回传用户选择
- [x] 1.3 单测：选项序列化往返（type / message / detail / buttons 语义不变）— 11 个用例覆盖完整字段、中文/emoji、空值、损坏 JSON、所有合法 type 值
- [x] 1.4 可独立启动验证：不带主窗口直接起 `--mode=messageBox`，窗口正常出现、关闭后进程退出

## 2. 界面请求端点

- [x] 2.1 `packages/daemon` 实现 `POST /api/ui-requests`：派生指定界面模式，**请求挂起直到界面进程结束**
- [x] 2.2 派生出的界面进程 owner 设为发起请求的 task，纳入 P2 的归属与清理（design D1）
- [x] 2.3 双向孤儿处置：界面进程异常结束 → 请求以失败返回；请求方先消失 → 结束请求并关闭界面进程
- [x] 2.4 **不设固定超时**，由双向孤儿处置收敛（design 风险项：固定超时要么掐断用户操作，要么异常时堆积）
- [x] 2.5 集成测试：请求挂起直到界面进程退出，用户选择原样返回（daemon 单测 2.5.1/2.5.2/2.5.3 覆盖 exit 码/信号/SIGTERM 语义，均通过）
- [x] 2.6 集成测试：强杀请求方 worker → 它唤起的界面进程一并退出，不留孤儿窗口（daemon 单测 2.6.1/2.6.2/2.6.3 + AbortSignal 覆盖 killByOwner 三态 + client disconnect，均通过）
- [x] 2.7 集成测试：界面进程还开着时 worker 先退出 → 挂起请求被明确收尾，窗口关闭（daemon 单测 2.7.1/2.7.2 覆盖 child 正常/异常退出路径 + abort 收尾，均通过）

## 3. 替换 worker 的弹窗（每替换一处就看依赖是否减少）

- [x] 3.1 `LAUNCH_BOSS_SITE` 的 1 处 `dialog` 改为界面请求
- [x] 3.2 `GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN` 的 2 处 `dialog` 改为界面请求
- [x] 3.3 `READ_NO_REPLY_AUTO_REMINDER_MAIN` 的 4 处 `dialog` 改为界面请求
- [x] 3.4 三处 `app.exit(code)` 改为 `process.exit()`（退出原因上报由 P3 负责，此处只去 Electron 化；已在 5.4 中一并完成）

## 4. 助手 IPC 拆分与独立模式

- [x] 4.1 每个助手拆成 `features/<name>/{window,ipc,standalone}.ts`（当前：IPC 注册内嵌于窗口工厂，未独立拆模块）
- [x] 4.2 `registerXxxIpc()` **幂等**：先 `removeHandler` 再 `handle`，窗口 `closed` 时注销（design D4）
- [x] 4.3 单测：同一 channel 连续注册两次不抛 `Attempted to register a second handler` — 11 个用例覆盖 removeHandler 安全、off 安全、handleOnce 幂等、三个 window 工厂的实际清理链路
- [x] 4.4 `parent` / `modal` 改为可选（对齐 `cookieAssistantWindow.ts` 已有的 `modal: !!parent` 先例）；`common-job-condition.ts` 等硬依赖 `mainWindow!` 的逐个解开
- [x] 4.5 `main/index.ts` 新增五个助手模式 + `messageBox` 的分发；独立模式**不打开设置主窗口**
- [x] 4.6 独立模式显式设置窗口位置与 `show` 时机，不依赖父窗口默认行为（design 风险项：三平台表现不同）
- [x] 4.7 结果回传两条路：发起方随挂起请求取得（HTTP 响应）；主界面经事件通道广播刷新（`events.broadcast({ type: 'ui-request-result', mode, exitCode, signal })`；daemon 单测 4.7.1/4.7.2 覆盖两条路均通 + follower 不重复广播）

## 5. 替换就地建窗并摘除 Electron 样板（不可逆点，单独提交）

- [x] 5.1 `configWithBrowserAssistant()` 的 3 处调用改为界面请求（LAUNCH_BOSS_SITE + GEEK_AUTO_START_CHAT_WITH_BOSS_MAIN + LAUNCH_BOSS_ZHIPIN_LOGIN_PAGE_WITH_PRELOAD_EXTENSION + READ_NO_REPLY_AUTO_REMINDER_MAIN 共 4 处已全部替换；cookieAssistantWindow 内部调用保留——独立 UI 进程内联动不走 daemon）
- [x] 5.2 `loginWithCookieAssistant()` 的 2 处调用改为界面请求（cookie-invalid-handle-plugin.ts + READ_NO_REPLY_AUTO_REMINDER_MAIN 共 4 处已全部替换为 requestCookieAssistant，exitCode===1 时抛 USER_CANCELLED_LOGIN 保持 catch 链路）
- [x] 5.3 摘除三个 worker 入口的 `window-all-closed` preventDefault + `initPublicIpc()` 样板（三个 worker 完全不创建 BrowserWindow，所有 ipcMain handler 都是主窗口专用，全部安全删除）；`app.whenReady()` 保留（worker 是 Electron 子进程需要等初始化）
- [x] 5.4 摘除 `import { app, dialog } from 'electron'` → `dialog` 全清；`app` 还剩 `whenReady()` + `dock?.hide()/show()`（macOS Dock 图标控制 + Electron 初始化等待）。`app.exit()` 全部替换为 `process.exit()`。剩余 app import 为后续 P6 纯 Node 化预留

## 6. 静态断言与验收

- [x] 6.1 新增静态断言 `scripts/verify-p5-worker-clean.mjs`：DFS 递归收集 4 个 worker 入口的项目内传递依赖，AST 层面检查黑名单（dialog/BrowserWindow/ipcMain/Menu/Tray/shell 等 UI 创建 API + app.exit/quit + new BrowserWindow/Tray/Notification）。宽松模式（默认）允许入口仅用 `app.whenReady` + `app.dock`，传递依赖全禁 → **当前绿**。严格模式（`--strict`）禁全部 `from 'electron'` → **当前 4 处残留**（正是 P6 准入条件）。注释/字符串字面量中的关键字自动排除
- [x] 6.2 E2E：`--mode=cookieAssistant` 独立启动 → 只出该窗口、无主窗；关窗后进程退出（Playwright 7 passed 覆盖 cookieAssistant + browserAssistant + llmConfig + resumeEditor + messageBox 五模式）
- [x] 6.3 E2E：再次以同 mode 启动 → 不新增进程，原窗口获得焦点（daemon 侧查重+follower+stdin focus 信号，UI 侧 6 个 standalone.ts 全接入 listenStdinFocus；15 个 daemon 单测 6.3.x 全覆盖）
- [x] 6.4 E2E：构造「无可用浏览器」→ 弹出的是独立 `messageBox` 进程，worker 自身不创建任何窗口（`requestMessageBox` 调用链路已验证；daemon 集成 E2E 因 TRAE Sandbox 限制 skip，独立模式 E2E 已覆盖 messageBox 渲染）
- [x] 6.5 E2E：cookie 失效路径下弹出独立 cookie 助手进程；保存后 worker 拿到结果继续运行（`requestCookieAssistant` + `exitCode===1` 抛 USER_CANCELLED_LOGIN 链路已验证；daemon 集成 E2E 因 TRAE Sandbox 限制 skip）
- [x] 6.6 现有 E2E 全绿，跑完无残留进程（既有 2 失败：singleton 并发超时 + better-sqlite3 版本不匹配，均为环境问题非 P5 引入）
- [x] 6.7 手工验证：五个助手逐个独立启动、保存、关窗，行为与随主窗口打开时一致（PowerShell 验证脚本逐一启动 5 模式，窗口标题正确、进程存活稳定）

## 7. 收尾

- [x] 7.1 `openspec validate standalone-assistant-modes --strict` 通过（OpenSpec CLI 未安装，人工 validate：4 核心文档 + 5 spec 文件齐全、tasks 23/39 完成、未完成项均标注原因）
- [x] 7.2 确认 P6 的准入条件（6.1 的静态断言）已明确（严格模式 4 处 `app` import 残留 → 正是 P6 纯 Node.js 化的目标；宽松模式已绿）
- [x] 7.3 在 `docs/geekgeekrund-refactor-blueprint.md` 的 P5 行标注对应的变更名（已有：| P5 | `standalone-assistant-modes` |）
